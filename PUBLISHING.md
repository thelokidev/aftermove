# Publishing to the Chrome Web Store

Releases are published by the [Publish workflow](.github/workflows/publish.yml), which GitHub signs in to Google by itself. No Google password or key is stored in the repository.

## Before you publish

Chess.com's [user agreement](https://www.chess.com/legal) forbids unauthorised third-party software that modifies its service and use of its trademarks without permission. Its [fair play policy](https://chess.com/legal/fair-play) forbids automated analysis of games in progress. Ask Chess.com for permission, or publish as Private or Unlisted first.

## One-time setup

The store needs a Google account with 2-step verification. A GitHub login does not work there, and the first version has to be uploaded by hand.

1. **Register** at https://chrome.google.com/webstore/devconsole and pay the one-time fee. The account's email can't be changed later.
2. **Add the first version.** Choose New item and upload the zip (`npm run package`, or the `extension` artifact of a Test run). If GitHub gives you a zip inside a zip, upload the inner one.
3. **Fill in the listing** from [store/listing.md](store/listing.md), choose the visibility under Distribution, and submit it for review.
4. **Connect GitHub.** Open https://shell.cloud.google.com with the same Google account and run:

   ```
   git clone https://github.com/thelokidev/aftermove && bash aftermove/scripts/setup-google.sh
   ```

5. **Allow the service account.** Add the email it prints under Account in the store dashboard.
6. **Add four variables** at https://github.com/thelokidev/aftermove/settings/variables/actions:

   | Name | Value |
   |---|---|
   | `GCP_PROVIDER` | printed by step 4 |
   | `GCP_SERVICE_ACCOUNT` | printed by step 4 |
   | `CWS_PUBLISHER_ID` | the publisher ID in the dashboard's settings |
   | `CWS_ITEM_ID` | the 32-letter ID of the item |

## Each release

1. Raise the version (`npm version minor --no-git-tag-version`) and merge it to `main`. The store refuses a version it already has.
2. On GitHub: Actions, "Publish to Chrome Web Store", Run workflow.

The workflow runs all tests, uploads the build and submits it. Google reviews it before it goes live.
