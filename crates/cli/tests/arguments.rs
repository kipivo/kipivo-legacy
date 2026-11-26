use std::process::Command;

#[test]
fn matches_version_help_and_invalid_argument_exit_codes() {
    let home = tempfile::tempdir().unwrap();
    let run = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_kipivo"))
            .args(args)
            .env("KIPIVO_HOME", home.path())
            .output()
            .unwrap()
    };
    for args in [["-v"], ["--version"]] {
        let result = run(&args);
        assert!(result.status.success());
        assert_eq!(
            String::from_utf8(result.stdout).unwrap().trim(),
            env!("CARGO_PKG_VERSION")
        );
    }
    assert!(run(&[]).status.success());
    assert!(run(&["--help"]).status.success());
    assert!(run(&["serve", "--help"]).status.success());
    assert_eq!(
        String::from_utf8(run(&["list"]).stdout).unwrap().trim(),
        "[]"
    );
    for args in [
        &["serve", "--port", "65536"][..],
        &["serve", "--port=0"],
        &["serve", "--port", "+2"],
        &["--version", "unexpected"],
        &["login", "--origin=https://example.org"],
        &["serve", "--port", "-1"],
        &["serve", "--port", "1.1"],
        &["login", "--origin"],
        &["login", "--origin", "http://kipivo.example"],
        &["whoami", "extra"],
        &["logout", "--x"],
        &["run", "check", "extra"],
        &["run", "shell"],
        &["status"],
        &["logs", "invalid-uuid"],
        &["status", "12345678123412341234123456789abc"],
        &["run", "check"],
        &["whoami"],
    ] {
        assert_eq!(run(args).status.code(), Some(1), "{args:?}");
    }
}
