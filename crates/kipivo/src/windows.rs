use std::{
    fs, io,
    os::windows::{ffi::OsStrExt, fs::MetadataExt},
    path::Path,
};
use windows_permissions::{
    constants::{AceFlags, AceType, SeObjectType::SE_FILE_OBJECT, SecurityInformation},
    utilities::current_process_sid,
    wrappers::GetNamedSecurityInfo,
    LocalBox, SecurityDescriptor, Sid,
};
use windows_sys::Win32::{
    Security::SECURITY_ATTRIBUTES,
    Storage::FileSystem::{CreateDirectoryW, FILE_ATTRIBUTE_REPARSE_POINT},
};

/// Create the final directory with a protected, inheritable ACL in the same operation.
/// Never rewrite an existing directory's ACL: KIPIVO_HOME might point at a shared folder.
pub(super) fn ensure_private_home(path: &Path) -> io::Result<()> {
    let path = std::path::absolute(path)?;
    if !path.try_exists()? {
        let parent = path
            .parent()
            .ok_or_else(|| io::Error::other("Missing state directory parent"))?;
        fs::create_dir_all(parent)?;
        let user = current_process_sid()?;
        let descriptor: LocalBox<SecurityDescriptor> =
            format!("O:{user}D:P(A;OICI;FA;;;{user})").parse()?;
        let attributes = SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor.as_ptr().cast(),
            bInheritHandle: 0,
        };
        let name: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        if name[..name.len() - 1].contains(&0) {
            return Err(io::Error::other("Invalid state directory path"));
        }
        // Both the null-terminated name and the descriptor outlive the Win32 call.
        if unsafe { CreateDirectoryW(name.as_ptr(), &attributes) } == 0 {
            let err = io::Error::last_os_error();
            if err.kind() != io::ErrorKind::AlreadyExists {
                return Err(err);
            }
        }
    }
    let meta = fs::symlink_metadata(&path)?;
    if !meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::Error::other("KIPIVO_HOME must be a private directory"));
    }
    ensure_private_acl(&path)
}

pub(super) fn ensure_private_acl(path: &Path) -> io::Result<()> {
    let user = current_process_sid()?;
    let system: LocalBox<Sid> = "S-1-5-18".parse()?;
    let admins: LocalBox<Sid> = "S-1-5-32-544".parse()?;
    let trusted = |sid: &Sid| sid == &*user || sid == &*system || sid == &*admins;
    let info = GetNamedSecurityInfo(
        path,
        SE_FILE_OBJECT,
        SecurityInformation::Dacl | SecurityInformation::Owner,
    )?;
    let denied = || {
        io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Kipivo state must be private to the current Windows user",
        )
    };
    let acl = info.dacl().ok_or_else(denied)?;
    if !info.owner().is_some_and(trusted) {
        return Err(denied());
    }
    let creator: LocalBox<Sid> = "S-1-3-0".parse()?;
    for index in 0..acl.len() {
        let entry = acl.get_ace(index).ok_or_else(denied)?;
        if entry.ace_type() == AceType::ACCESS_DENIED_ACE_TYPE {
            continue;
        }
        let sid = entry.sid().ok_or_else(denied)?;
        let creator_only = entry.flags().contains(AceFlags::InheritOnly) && sid == &*creator;
        if entry.ace_type() != AceType::ACCESS_ALLOWED_ACE_TYPE || !(trusted(sid) || creator_only) {
            return Err(denied());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_permissions::wrappers::SetNamedSecurityInfo;

    #[test]
    fn protects_new_children_even_in_a_shared_custom_directory() {
        let dir = tempfile::tempdir().unwrap();
        let shared = dir.path().join("shared");
        fs::create_dir(&shared).unwrap();
        let user = current_process_sid().unwrap();
        let acl: LocalBox<SecurityDescriptor> = format!("D:P(A;OICI;FA;;;{user})(A;OICI;FR;;;WD)")
            .parse()
            .unwrap();
        SetNamedSecurityInfo(
            &shared,
            SE_FILE_OBJECT,
            SecurityInformation::Dacl | SecurityInformation::ProtectedDacl,
            None,
            None,
            acl.dacl(),
            None,
        )
        .unwrap();
        assert!(ensure_private_home(&shared).is_err());
        let home = shared.join("state");
        ensure_private_home(&home).unwrap();
        let target = home.join("credentials.json");
        fs::write(&target, "{}").unwrap();
        ensure_private_acl(&target).unwrap();
    }
}
