import {
  emailVerification,
  maxQueryLength,
  type DirectoryListInput,
} from "@kipivo/admin/directory";
import { accountRoles } from "@kipivo/rbac";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { Label } from "@kipivo/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@kipivo/ui/components/native-select";
import { useState } from "react";
import { roleLabel } from "@/features/account/access-labels";

export type DirectoryFilters = Pick<DirectoryListInput, "query" | "role" | "verification">;

export function DirectorySearch({ onSearch }: { onSearch(filters: DirectoryFilters): void }) {
  const [draft, setDraft] = useState<DirectoryFilters>({});
  return (
    <form
      role="search"
      aria-label="Account directory"
      className="mb-4 grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch({ ...draft, query: draft.query?.trim() || undefined });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="grid gap-1.5">
          <Label htmlFor="account-search">Search by name or email</Label>
          <Input
            id="account-search"
            type="search"
            value={draft.query ?? ""}
            maxLength={maxQueryLength}
            onChange={(event) => setDraft({ ...draft, query: event.currentTarget.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="account-role">Filter by role</Label>
          <NativeSelect
            id="account-role"
            value={draft.role ?? ""}
            onChange={(event) =>
              setDraft({
                ...draft,
                role: accountRoles.find((role) => role === event.currentTarget.value),
              })
            }
          >
            <NativeSelectOption value="">All roles</NativeSelectOption>
            {accountRoles.map((role) => (
              <NativeSelectOption key={role} value={role}>
                {roleLabel[role]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="account-verification">Email verification</Label>
          <NativeSelect
            id="account-verification"
            value={draft.verification ?? ""}
            onChange={(event) =>
              setDraft({
                ...draft,
                verification: emailVerification.options.find(
                  (option) => option === event.currentTarget.value,
                ),
              })
            }
          >
            <NativeSelectOption value="">Any status</NativeSelectOption>
            <NativeSelectOption value="verified">Verified</NativeSelectOption>
            <NativeSelectOption value="unverified">Unverified</NativeSelectOption>
          </NativeSelect>
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="outline">
          Search
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setDraft({});
            onSearch({});
          }}
        >
          Clear
        </Button>
      </div>
    </form>
  );
}
