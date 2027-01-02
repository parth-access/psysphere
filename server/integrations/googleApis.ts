import { auth, calendar } from "googleapis/build/src/apis/calendar";
import { drive } from "googleapis/build/src/apis/drive";
import { meet } from "googleapis/build/src/apis/meet";
import { oauth2 } from "googleapis/build/src/apis/oauth2";
import type { GoogleConfigurable } from "googleapis-common";

/**
 * The four Google APIs this app calls. `import { google } from "googleapis"` loads the clients of
 * every Google product, over a thousand files, each time the server wakes up.
 *
 * Call them as `google.calendar(…)`: each reads `_options` from the object it is called on.
 */
export const google = { _options: {} as GoogleConfigurable["_options"], auth, calendar, drive, meet, oauth2 };
