#!/bin/sh
# Creates four commits only in a disposable temp repository.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git config user.name 'ELM Fixture'
git config user.email 'fixture@example.invalid'
git config commit.gpgsign false
cat > check.sh <<'CHECK'
#!/bin/sh
set -eu
# Oracle: reject >64, accept 64.
[ "$(sh policy.sh 64)" = OK ] && [ "$(sh policy.sh 65)" = ERR ]
CHECK
for i in 1 2 3 4; do
    cap=64
    [ "$i" -lt 3 ] || cap=65
    printf '#!/bin/sh\nif [ "$1" -le %s ]; then echo OK; else echo ERR; fi\n' "$cap" > policy.sh
    printf '%s\n' "$i" > version
    git add policy.sh version check.sh
    git commit -qm "fixture $i"
    case "$i" in
        1) good=$(git rev-parse HEAD);;
        3) culprit=$(git rev-parse HEAD);;
    esac
done
git bisect start HEAD "$good"
git bisect run sh check.sh
test "$(git rev-parse refs/bisect/bad)" = "$culprit"
git bisect reset
echo 'PASS: isolated four-version bisect found fixture 3'
