/** Proxy rules for the iPhone widget contract. */

export function isWidgetSummary(path: string[]) {
  return path.join("/") === "v1/widget-summary";
}

export function passthroughHeaders(path: string[], upstream: Headers) {
  const names = ["retry-after"];
  if (isWidgetSummary(path) || path[0] === "widget-token") {
    names.push("cache-control");
  }
  return names.flatMap((name): [string, string][] => {
    const value = upstream.get(name);
    return value ? [[name, value]] : [];
  });
}

export function widgetServerError() {
  return Response.json(
    { error: { code: "server_error", message: "Something went wrong" } },
    { status: 500, headers: { "cache-control": "private, no-store" } },
  );
}
