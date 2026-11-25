export type OrgSummary = {
  id: string;
  name: string;
  slug: string;
  createdAt?: string;
};

type OrgMember = {
  id: string;
  userId: string;
  role: string;
  user?: {
    id?: string;
    name?: string | null;
    email?: string | null;
  };
};

export type OrgInvitation = {
  id: string;
  organizationId: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt?: string;
  organizationName?: string;
};

export type FullOrg = OrgSummary & {
  members: OrgMember[];
  invitations: OrgInvitation[];
};
