import { expect, test } from "bun:test";
import { normalize } from "./check-proxies";

test("proxy candidates are trimmed, filtered and deduplicated by canonical URL", () => {
  expect([...normalize([
    " http://a.example:8080 ",
    "http://a.example:8080/",
    "http://b.example:80",
    "# http://comment.example:80",
    "https://secure.example:443",
    "http://path.example:8080/not-allowed",
    "",
    "http://zero.example:0",
  ]).values()]).toEqual(["http://a.example:8080", "http://b.example:80"]);
});
