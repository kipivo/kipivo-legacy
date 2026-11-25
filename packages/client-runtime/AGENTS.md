# Client runtime

Keep connection lifecycle and retry logic independent of React, Node, and browser UI. Applications supply their own transport, report when it is connected, and translate failures for their UI. Use `bun run kpdev test --filter=@kipivo/client-runtime` to verify connection behavior.
