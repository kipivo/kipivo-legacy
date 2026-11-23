import { createFileRoute } from "@tanstack/react-router";
import { guideHead, guideHeaders } from "../../../guide";
import { loadPolicy, PolicyArticle } from "../../../policy";

export const Route = createFileRoute("/(legal)/{-$language}/terms")({
  loader: ({ params }) => loadPolicy("terms", params.language),
  head: guideHead,
  headers: guideHeaders,
  component: Terms,
});

function Terms() {
  return <PolicyArticle guide={Route.useLoaderData()} />;
}
