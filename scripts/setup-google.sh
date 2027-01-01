#!/usr/bin/env bash
# One-time setup, run in Google Cloud Shell (https://shell.cloud.google.com) by the owner of the
# store account. It lets this repository's publish workflow, on main, act as one service account.
# No key or password is created. Usage: bash scripts/setup-google.sh [existing-project-id]
set -euo pipefail

REPO='thelokidev/aftermove'
REPO_ID='1519934654'
WORKFLOW="$REPO/.github/workflows/publish.yml@refs/heads/main"

PROJECT="${1:-}"
if [ -z "$PROJECT" ]; then
  PROJECT="aftermove-publish-$RANDOM$RANDOM"
  gcloud projects create "$PROJECT" --name="Aftermove publishing"
  echo "If a later step fails, run this again with: bash scripts/setup-google.sh $PROJECT"
fi
ACCOUNT="store-publisher@$PROJECT.iam.gserviceaccount.com"
in_project() { gcloud "$@" --project="$PROJECT" --quiet; }

in_project services enable chromewebstore.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com

in_project iam service-accounts describe "$ACCOUNT" >/dev/null 2>&1 ||
  in_project iam service-accounts create store-publisher --display-name="Chrome Web Store publisher"
in_project iam workload-identity-pools describe github --location=global >/dev/null 2>&1 ||
  in_project iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
in_project iam workload-identity-pools providers describe aftermove --location=global --workload-identity-pool=github >/dev/null 2>&1 ||
  in_project iam workload-identity-pools providers create-oidc aftermove --location=global --workload-identity-pool=github \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
    --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.workflow_ref == '$WORKFLOW'"

POOL=$(in_project iam workload-identity-pools describe github --location=global --format='value(name)')
# A new service account can take a few seconds to become visible.
for try in 1 2 3 4 5 6; do
  in_project iam service-accounts add-iam-policy-binding "$ACCOUNT" --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/$POOL/attribute.repository_id/$REPO_ID" >/dev/null && break
  [ "$try" = 6 ] && exit 1
  sleep 10
done

cat <<DONE

Done. Add these at https://github.com/$REPO/settings/variables/actions (they are not secret):

  GCP_PROVIDER         $POOL/providers/aftermove
  GCP_SERVICE_ACCOUNT  $ACCOUNT

Then add the service account's email under Account in the Chrome Web Store dashboard.
DONE
