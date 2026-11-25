import { Button } from "@kipivo/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import { useId, useState, type SubmitEvent } from "react";
import { authRequest } from "@/features/account/auth-client";

import type { OrgSummary } from "./types";
import type { OrganizationActions } from "./use-organizations";

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function CreateOrganization({
  actions: { busy, run, setErrorMessage },
}: {
  actions: OrganizationActions;
}) {
  const nameId = useId();
  const slugId = useId();
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  async function createOrg(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = orgName.trim();
    const slug = (orgSlug.trim() || slugify(name)).trim();
    if (!name || !slug) {
      setErrorMessage("Enter a name and URL slug for the organization.");
      return;
    }
    await run(
      "create",
      async () => {
        const response = await authRequest("/organization/create", {
          body: { name, slug },
        });
        const created = (await response.json()) as OrgSummary;
        await authRequest("/organization/set-active", {
          body: { organizationId: created.id },
        });
        setOrgName("");
        setOrgSlug("");
        setSlugEdited(false);
        return `Created "${created.name}" and set it as active.`;
      },
      (status) =>
        status === 400 || status === 409
          ? "That slug is already in use or invalid. Choose a different slug."
          : "Could not create the organization.",
    );
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => void createOrg(e)}>
      <h4 className="font-medium">Create organization</h4>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={nameId}>Organization name</FieldLabel>
          <Input
            id={nameId}
            value={orgName}
            onChange={(event) => {
              const next = event.target.value;
              setOrgName(next);
              if (!slugEdited) setOrgSlug(slugify(next));
            }}
            placeholder="Acme Studio"
            required
            maxLength={80}
            disabled={busy !== null}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={slugId}>URL slug</FieldLabel>
          <Input
            id={slugId}
            value={orgSlug}
            onChange={(event) => {
              setSlugEdited(true);
              setOrgSlug(event.target.value);
            }}
            placeholder="acme-studio"
            required
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            maxLength={48}
            disabled={busy !== null}
          />
          <FieldDescription>Lowercase letters, numbers, and hyphens.</FieldDescription>
        </Field>
      </FieldGroup>
      <div>
        <Button type="submit" disabled={busy !== null}>
          {busy === "create" ? "Creating…" : "Create organization"}
        </Button>
      </div>
    </form>
  );
}
