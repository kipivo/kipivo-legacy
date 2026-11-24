# Redis and object storage

The API owns the Redis and S3-compatible clients. Keep credentials and resource access in server code.

Signed-in users can open **Files** in the Web workspace to upload, download, and delete their own files. Configure the API's S3 connection and apply the database migrations to enable it. PostgreSQL stores file metadata and ownership. The API writes the contents to the configured private bucket under its `kipivo/files/` prefix. Uploads and attachment downloads use the same-origin API. The bucket can be reached privately from the API, without browser CORS rules or a public bucket policy. Each file can be up to 25 MiB.

- `@kipivo/cache/factory` provides `createCache` with `getJson`, `setJson`, and `delete`. Writes require a positive TTL in seconds. The client prefixes keys with `kipivo:`.
- `@kipivo/cache` exports a shared `cache` instance configured from `REDIS_URL`. It exports `null` when the variable is unset.
- `@kipivo/storage/factory` provides `createObjectStorage` for binary objects. Use relative object paths. The client stores them under `kipivo/` in the configured bucket.
- `@kipivo/storage` exports a shared `storage` instance from the `S3_*` variables. It exports `null` when the entire group is unset.

On API shutdown, the database pool is ended and the Redis client is disconnected. Calling `dispose()` aborts that storage instance’s outstanding fetches and rejects new operations.

## Cloud board notifications

API replicas use Redis Pub/Sub to notify open personal and team boards after a task update commits. A channel name is scoped to the installation, board type and board ID using HMAC. Its message is empty. Task titles, notes and revisions stay in PostgreSQL. Configure replicas of an installation with the same `DATABASE_URL`, `AUTH_SECRET` and `REDIS_URL`. The Redis account needs publish and subscribe access to `kipivo:board:v1:*`.

The API shares one lazy subscriber connection across active board channels and uses its command connection for publishing. A watch rechecks the authoritative revision after subscribing and again after notification or timeout. Team watches recheck membership with the revision. When Redis is unconfigured or the subscription fails, clients check the revision every 15 seconds. At 512 simultaneous held watches on one API process, additional requests also use this polling path. If publication or subscription fails, the API logs `board.notifications_unavailable` with the operation at most once per minute per process.

## Storage operations

| Method                                          | Result                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `write(key, bytes, { contentType, signal })`    | Store bytes with an optional content type.                                             |
| `read(key, { signal })`                         | Read bytes into memory, or return `null` on a miss.                                    |
| `readStream(key, { signal })`                   | Read a stream and its metadata, or return `null` on a miss.                            |
| `stat(key, { signal })`                         | Read size, content type, ETag, and last modified via HEAD, or return `null` on a miss. |
| `delete(key, { signal })`                       | Delete the object.                                                                     |
| `presignRead(key, { expiresIn })`               | Sign a GET for one object.                                                             |
| `presignWrite(key, { expiresIn, contentType })` | Sign a PUT for one object, optionally binding its content type.                        |

Options are optional. Missing metadata fields are `null`. Use the returned stream or cancel its body when you finish. An HTTP failure throws `ObjectStorageError` with its method and status, except for read and metadata misses. S3 can report a missing object as `403` for credentials without bucket listing permission. [Amazon S3 HeadObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html)

Presigning returns `{ url, method, headers }`. Send the URL unchanged and pass the returned headers with the request. Links default to 300 seconds and accept integer lifetimes from 1 second to 7 days. A PUT writes to the signed key, so generate a distinct key when each upload needs its own object. [Amazon S3 presigned uploads](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)

Issue links from trusted server code after authorizing the key. For browser uploads, the configured endpoint must be reachable by the browser and the bucket's CORS policy must allow the request method, origin, and headers.

## API environment

Configure each resource independently. Omit `REDIS_URL` to run without Redis. Omit all five S3 variables to run without object storage. Set all five when enabling S3.

| Variable               | Value                                                  |
| ---------------------- | ------------------------------------------------------ |
| `REDIS_URL`            | Redis connection URL using `redis://` or `rediss://`   |
| `S3_ENDPOINT`          | HTTP(S) endpoint of a path-style S3-compatible service |
| `S3_BUCKET`            | Name of the existing private bucket                    |
| `S3_REGION`            | Signing region expected by the provider                |
| `S3_ACCESS_KEY_ID`     | Access key for the API                                 |
| `S3_SECRET_ACCESS_KEY` | Secret key for the API                                 |

Redis and S3 operate independently of PostgreSQL and authentication. The API's `/readyz` continues to check PostgreSQL connectivity and the authentication tables.

## Railway

Railway provisions Redis and passes the API a reference to its private `REDIS_URL`. Keep Redis private and use the reference from within the same Railway environment.

Provision a private bucket with an external S3-compatible provider and give the API credentials to read, write, and delete objects under `kipivo/` in that bucket. Use an HTTPS endpoint reachable from the API and keep public bucket access disabled. Set the five S3 variables on the Railway API service. The Railway configuration preserves values already set there.

## Local verification

Run `bun run kpdev test resources` from the repository root with Docker running. The suite starts temporary Redis and RustFS containers and provisions its own bucket. See [resource tests](testing.md#resource-tests) for details.
