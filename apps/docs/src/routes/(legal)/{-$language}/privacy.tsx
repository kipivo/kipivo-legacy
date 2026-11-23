import { createFileRoute } from "@tanstack/react-router";
import { guideHead, guideHeaders } from "../../../guide";
import { loadPolicy, PolicyArticle } from "../../../policy";

export const Route = createFileRoute("/(legal)/{-$language}/privacy")({
  loader: ({ params }) => loadPolicy("privacy", params.language),
  head: guideHead,
  headers: guideHeaders,
  component: Privacy,
});

function Privacy() {
  return <PolicyArticle guide={Route.useLoaderData()} />;
}
