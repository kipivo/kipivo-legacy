import { fileId, fileList } from "@kipivo/account/files";
import { z } from "zod";
import { sessionRead, trustedWrite } from "./policies";
import { restRoute } from "./rest";

const storageUnavailable = { message: "File storage is unavailable." };

export const filesContract = {
  list: sessionRead
    .meta(
      restRoute({ method: "GET", path: "/files", summary: "List your files and account quota" }),
    )
    .errors({ SERVICE_UNAVAILABLE: storageUnavailable })
    .output(fileList),
  delete: trustedWrite
    .meta(restRoute({ method: "DELETE", path: "/files/{id}", summary: "Delete your file" }))
    .errors({
      NOT_FOUND: { message: "File not found." },
      SERVICE_UNAVAILABLE: storageUnavailable,
    })
    .input(z.strictObject({ id: fileId }))
    .output(z.object({ deleted: z.literal(true) })),
};
