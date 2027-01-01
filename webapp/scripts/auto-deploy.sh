#!/usr/bin/env bash
# 깃허브에 코드가 올라오면 저절로 배포되게 한다. Google Cloud Shell에서 처음 한 번만 실행한다.
#   bash webapp/scripts/auto-deploy.sh
# 열쇠 파일은 만들지 않는다. 구글이 아래 저장소와 브랜치에서 온 요청에만 잠깐 권한을 준다.
# 여러 번 실행해도 된다.
set -euo pipefail

PROJECT=${1:-dad-memo}
REPO_ID=1500200954 # kjoon24/dad-memo. 이름과 달리 번호는 다른 저장소가 가질 수 없다.
BRANCHES="'refs/heads/main', 'refs/heads/claude/project-thread-af2r01'"
POOL=github
PROVIDER=dad-memo
SA="github-deploy@$PROJECT.iam.gserviceaccount.com"

g() { gcloud "$@" --project="$PROJECT" --quiet; }
# 방금 만든 것이 구글 쪽에 퍼지기까지 조금 걸려서 몇 번 다시 해 본다.
retry() {
  local i
  for i in 1 2 3 4 5 6; do
    if "$@" > /dev/null; then return 0; fi
    echo "  잠시 뒤 다시 해 볼게요 ($i/6)"
    sleep "${RETRY_WAIT:-10}"
  done
  echo "설정하지 못했어요. 위에 나온 내용을 그대로 보내 주세요." >&2
  return 1
}

echo "[1/4] 필요한 기능 켜기"
g services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
[[ $NUMBER =~ ^[0-9]+$ ]]

echo "[2/4] 배포만 할 수 있는 계정 만들기"
g iam service-accounts describe "$SA" > /dev/null 2>&1 ||
  g iam service-accounts create github-deploy --display-name="GitHub deploy"
# 메모 내용과 사진을 읽는 권한은 넣지 않는다.
for role in firebasehosting.admin firebaserules.admin datastore.indexAdmin serviceusage.serviceUsageConsumer; do
  retry gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role="roles/$role" --condition=None --quiet
done

echo "[3/4] 깃허브 저장소 확인 방법 정하기"
g iam workload-identity-pools describe "$POOL" --location=global > /dev/null 2>&1 ||
  g iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub"
action=create-oidc
if g iam workload-identity-pools providers describe "$PROVIDER" --location=global --workload-identity-pool="$POOL" > /dev/null 2>&1; then
  action=update-oidc
fi
retry g iam workload-identity-pools providers "$action" "$PROVIDER" --location=global --workload-identity-pool="$POOL" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.ref in [$BRANCHES]"

echo "[4/4] 저장소와 배포 계정 잇기"
retry g iam service-accounts add-iam-policy-binding "$SA" --role=roles/iam.workloadIdentityUser --condition=None \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID"

echo
echo "다 됐어요! 이제 코드가 올라오면 저절로 배포돼요."
