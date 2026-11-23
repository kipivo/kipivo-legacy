import "@tanstack/react-start/server-only";
import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";
import { stripDocsBase } from "../mount";
import { guidePath } from "./language";

export default createServerEntry({
  fetch: createStartHandler({
    handler: defaultStreamHandler,
    inlineCss: ({ request }) => {
      const { slugs } = guidePath(stripDocsBase(new URL(request.url).pathname));
      return slugs.length === 0;
    },
  }),
});
