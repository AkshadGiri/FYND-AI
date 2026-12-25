# HTTP Caching Handbook

## Freshness and the Cache-Control header

HTTP caching lets browsers, CDNs and reverse proxies reuse a stored response instead of contacting the origin server. The `Cache-Control` response header is the primary mechanism for controlling caching behaviour. The `max-age` directive specifies, in seconds, how long a response is considered fresh. For example, `Cache-Control: max-age=3600` allows a cache to reuse the response for one hour without revalidation. The `s-maxage` directive applies only to shared caches such as CDNs and overrides `max-age` for them.

The `no-store` directive forbids any cache from storing the response at all and should be used for sensitive data such as banking pages. The `no-cache` directive is frequently misunderstood: it does not prevent storage, it requires the cache to revalidate the response with the origin before every reuse. The `private` directive allows only the end user's browser to cache the response, not shared caches.

## Validation with ETag and Last-Modified

When a cached response becomes stale, the cache can revalidate it instead of downloading the full body again. The origin attaches an `ETag` header, an opaque identifier for a specific version of the resource. On revalidation the client sends the stored value in an `If-None-Match` request header. If the resource has not changed, the server replies with `304 Not Modified` and an empty body, which saves bandwidth. The older `Last-Modified` and `If-Modified-Since` headers provide the same mechanism using timestamps with one-second resolution.

Strong ETags indicate byte-for-byte identical content. Weak ETags, prefixed with `W/`, indicate semantically equivalent content and cannot be used for byte-range requests.

## Serving stale content

The `stale-while-revalidate` directive allows a cache to serve a stale response immediately while it revalidates in the background. For example, `Cache-Control: max-age=60, stale-while-revalidate=300` serves fresh content for 60 seconds, then for the next 300 seconds serves stale content instantly while fetching an update. The `stale-if-error` directive allows serving stale content when the origin returns a 5xx error, which improves resilience during outages.

## Cache keys and the Vary header

A cache identifies stored responses by a cache key, usually the request method and URL. The `Vary` response header adds request headers to the cache key. `Vary: Accept-Encoding` ensures that gzip and brotli variants are stored separately. Overusing `Vary`, for instance with `Vary: User-Agent`, fragments the cache into thousands of variants and destroys the hit ratio.

## Cache busting for static assets

Static assets such as JavaScript bundles are best served with long lifetimes, for example `Cache-Control: public, max-age=31536000, immutable`, combined with fingerprinted filenames like `app.3f9a1c.js`. When the content changes, the filename changes, so clients fetch the new asset immediately. The `immutable` directive tells browsers not to revalidate the asset even when the user reloads the page.

## Invalidation at the CDN

CDNs offer purge APIs to remove content before it expires. Purging by surrogate key, also called cache tags, lets an application invalidate every page that depends on a product record with a single request, rather than enumerating URLs.
