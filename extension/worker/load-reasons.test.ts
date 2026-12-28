import { test } from "node:test";
import assert from "node:assert/strict";
import { reasonFor } from "./load-reasons.ts";

test("each of Chrome's errors becomes one of four simple reasons", () => {
  const expected = {
    site_unreachable: ["CONNECTION_REFUSED", "CONNECTION_RESET", "EMPTY_RESPONSE", "INTERNET_DISCONNECTED", "ADDRESS_UNREACHABLE", "TOO_MANY_REDIRECTS"],
    address_not_found: ["NAME_NOT_RESOLVED", "NAME_RESOLUTION_FAILED"],
    unsafe_site: ["CERT_AUTHORITY_INVALID", "CERT_DATE_INVALID", "CERT_COMMON_NAME_INVALID", "CERTIFICATE_TRANSPARENCY_REQUIRED", "SSL_PROTOCOL_ERROR"],
    too_slow: ["TIMED_OUT", "CONNECTION_TIMED_OUT"],
  };
  for (const [reason, errors] of Object.entries(expected)) {
    for (const error of errors) assert.equal(reasonFor(`net::ERR_${error}`), reason, error);
  }
  assert.equal(reasonFor("net::ERR_SOMETHING_NEW"), "site_unreachable");
});

test("a load that was only called off isn't a problem", () => {
  assert.equal(reasonFor("net::ERR_ABORTED"), null); // also for a download, and when another page is opened meanwhile
});
