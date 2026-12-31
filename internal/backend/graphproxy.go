package backend

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Reaching the live graph view from a browser that is not on the SuperLeo host.
//
// The view binds 127.0.0.1 and has no authentication: the page it serves is the
// whole brain, so a listener on any other interface would be an unauthenticated
// read of everything in it. That is right, and it means a browser anywhere else
// — which is how SuperLeo is actually used, over the network at a domain —
// cannot reach it at all. The page used to explain that and offer an `ssh -L`
// command, which is honest and is not a feature working.
//
// SuperLeo runs on that host and already has a front door. So it proxies: the
// tab asks SuperLeo, SuperLeo asks loopback, and the view inherits the
// authentication it does not have. This is exactly what liveview's own package
// documentation tells an embedder to do.
//
// The proxy is mounted behind requireAuth like every other non-public path. It
// must be: without that it would be the wider listener the view deliberately
// refuses to open.

// GraphProxyPrefix is where the view is mounted.
const GraphProxyPrefix = "/graph"

// cortexBaseTag matches CortexDB liveview's <base ... data-cortexdb-base> tag.
// Liveview only rewrites it when mounted in-process via http.StripPrefix; over
// an HTTP reverse proxy liveview sees "/" and emits <base href="/">, which
// causes relative ./assets/* and api/* fetches to resolve against the app root
// instead of /graph/.
var cortexBaseTag = regexp.MustCompile(`<base\b[^>]*\bdata-cortexdb-base\b[^>]*>`)

// CortexDB v2.190.1–v2.192.0 bundles 3d-force-graph@1.81.5 alongside an override
// pinning three-forcegraph@1.41.14. 3d-force-graph enumerates newer properties
// (linkDirectionalParticleOffset, optimizeNodeRendering, optimizeLinkRendering)
// via kapsule-link's linkProp, which crashes at module init (`n[t] is not a
// function`) and blanks the entire Knowledge graph. Guarding missing methods
// restores the 3D scene without touching any props that exist.
var (
	brokenKapsuleLink = []byte(`linkProp:function(t){return{default:n[t](),onChange(n,r){r[e][t](n)},triggerUpdate:!1}}`)
	fixedKapsuleLink  = []byte(`linkProp:function(t){return{default:typeof n[t]==="function"?n[t]():void 0,onChange(n,r){typeof r[e][t]==="function"&&r[e][t](n)},triggerUpdate:!1}}`)
)

func needsPlainBody(path string) bool {
	return !strings.HasPrefix(path, "/assets/") || strings.HasPrefix(path, "/assets/GraphView-")
}

// NewGraphProxy returns a handler that forwards to whatever view is running.
//
// The target is looked up per request rather than captured once: the view
// starts on demand, and it restarts on a different port whenever the memory
// backend changes. A proxy holding the first address it ever saw would answer
// for a brain nobody is reading any more.
func NewGraphProxy(target func() string) http.Handler {
	proxy := &httputil.ReverseProxy{
		// Flushed immediately because this is a live stream. The default
		// buffers, which would turn a view whose whole point is keeping up
		// into a page that draws once and then sits there.
		FlushInterval: -1,
		Rewrite: func(r *httputil.ProxyRequest) {
			raw := target()
			if raw == "" {
				return
			}
			u, err := url.Parse(raw)
			if err != nil {
				return
			}
			r.Out.URL.Scheme = u.Scheme
			r.Out.URL.Host = u.Host
			r.Out.Host = u.Host
			// The page asks for its stream relative to itself, so requests
			// arrive under the mount point. The view knows nothing about that
			// prefix and would 404 its own endpoints.
			r.Out.URL.Path = strings.TrimPrefix(r.In.URL.Path, GraphProxyPrefix)
			if r.Out.URL.Path == "" {
				r.Out.URL.Path = "/"
			}
			// Request uncompressed HTML and the GraphView bundle so ModifyResponse
			// can rebase <base> and guard kapsule-link without touching SSE streams.
			if needsPlainBody(r.Out.URL.Path) {
				r.Out.Header.Del("Accept-Encoding")
			}
			// The query goes through untouched: the view reads its own options
			// from it (?panels=0 and friends), and the proxy has no opinion.
			r.Out.URL.RawQuery = r.In.URL.RawQuery
		},
		ModifyResponse: func(resp *http.Response) error {
			if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Encoding") != "" {
				return nil
			}
			ct := strings.ToLower(resp.Header.Get("Content-Type"))
			isHTML := strings.Contains(ct, "text/html")
			isGraphJS := strings.Contains(ct, "javascript") && resp.Request != nil && strings.HasPrefix(resp.Request.URL.Path, "/assets/GraphView-")
			if !isHTML && !isGraphJS {
				return nil
			}
			body, err := io.ReadAll(resp.Body)
			_ = resp.Body.Close()
			if err != nil {
				return err
			}
			if isHTML {
				body = cortexBaseTag.ReplaceAll(body, []byte(`<base href="`+GraphProxyPrefix+`/" data-cortexdb-base>`))
			} else if bytes.Contains(body, brokenKapsuleLink) {
				body = bytes.ReplaceAll(body, brokenKapsuleLink, fixedKapsuleLink)
				resp.Header.Set("Cache-Control", "no-cache")
			}
			resp.Body = io.NopCloser(bytes.NewReader(body))
			resp.ContentLength = int64(len(body))
			resp.Header.Set("Content-Length", strconv.Itoa(len(body)))
			resp.Header.Del("Transfer-Encoding")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			// The view is loopback on this host, so a failure here is it being
			// gone rather than a network anyone can do something about.
			http.Error(w, "the graph view is not running: "+err.Error(), http.StatusServiceUnavailable)
		},
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if target() == "" {
			http.Error(w, "the graph view is not running", http.StatusServiceUnavailable)
			return
		}
		// Without the trailing slash every relative URL on the page resolves
		// one level too high — a page that loads and then quietly fails to
		// find its own stream, which is worse than an error.
		if r.URL.Path == GraphProxyPrefix {
			http.Redirect(w, r, GraphProxyPrefix+"/", http.StatusMovedPermanently)
			return
		}
		proxy.ServeHTTP(w, r)
	})
}

// graphProxyIdleTimeout is unused by the proxy itself and kept as the reason
// the server's write timeout must not apply here: an SSE connection is meant to
// stay open, and a deadline would cut the stream on a schedule.
const graphProxyIdleTimeout = 0 * time.Second
