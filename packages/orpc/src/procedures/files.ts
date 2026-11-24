import { FileStorageError, type FileSpace } from "@kipivo/core/files";
import { createSignedIn } from "./builders";

export function createFileProcedures(service: FileSpace | undefined) {
  const files = createSignedIn(service).files;
  return {
    list: files.list.handler(({ context }) => context.service.list(context.actorId)),
    delete: files.delete.handler(async ({ context, input, errors }) => {
      const removed = await context.service.remove(context.actorId, input.id).catch((cause) => {
        if (cause instanceof FileStorageError) throw errors.SERVICE_UNAVAILABLE({ cause });
        throw cause;
      });
      if (!removed) throw errors.NOT_FOUND();
      return { deleted: true };
    }),
  };
}
