import { describe, expect, it } from "vitest";

import { isObserveOnlyShellCommand } from "./shell-live-probe.js";
import { isProvablyReadOnlyShellCommand } from "./shell-read-only.js";

describe("isObserveOnlyShellCommand", () => {
  it.each([
    "curl localhost:3000/health",
    "curl -s http://localhost:3000/health",
    "curl -fsSL https://example.test/status | jq .ok",
    "curl -so /dev/null -w '%{http_code}' http://127.0.0.1:8080/ready",
    "curl -s -o /dev/null --write-out '%{http_code}\\n' --max-time 5 localhost:8080",
    "curl -sI -H 'Accept: application/json' https://example.test/",
    "curl -X GET --connect-timeout 2 localhost:9000/metrics",
    "curl -m5 -s localhost:3000 2>&1 | head -5",
    "sleep 2 && curl -s localhost:3000/health",
    "sleep 0.5; docker ps",
    "docker ps -a --format '{{.Names}}'",
    "docker logs --tail 50 web",
    "docker inspect web | grep Status",
    "docker container ls",
    "docker compose ps",
    "docker compose -f infra/compose.yml -p shop logs --tail 20 api",
    "docker-compose ps",
    "podman images",
    "kubectl get pods -n shop -o wide",
    "kubectl logs deploy/api --tail 20",
    "kubectl get pods -A --no-headers -o=wide",
    "curl -sf HTTP://localhost:8080/ready",
    "git status && ls"
  ])("reads `%s` as looking only", (command) => {
    expect(isObserveOnlyShellCommand(command)).toBe(true);
  });

  it.each([
    // A request that sends something or names its own method.
    "curl -X POST https://example.test/hook",
    "curl --request DELETE localhost:3000/items/4",
    "curl -d 'a=1' localhost:3000/items",
    "curl --data-binary @body.json localhost:3000/items",
    "curl --json '{}' localhost:3000/items",
    "curl -F file=@a.txt localhost:3000/upload",
    "curl -T a.txt localhost:3000/upload",
    "curl -sXPOST localhost:3000/items",
    // A call that writes a file or reads its options from one.
    "curl -o page.html https://example.test/",
    "curl -O https://example.test/a.tgz",
    "curl -s https://example.test/ > page.html",
    "curl -K options.txt https://example.test/",
    "curl -w '%output{log.txt}%{http_code}' localhost:3000",
    "curl -w @format.txt localhost:3000",
    "curl -H @headers.txt localhost:3000",
    "curl --max-time=5 localhost:3000",
    // Text the shell rewrites, or another program's code.
    "curl -s localhost:$PORT/health",
    'curl -s "$URL"',
    "curl -s $(cat url.txt)",
    "curl -s localhost:3000 | sh",
    "sudo curl -s localhost:3000",
    "./curl -s localhost:3000",
    "curl -s",
    // Container and cluster commands that change something.
    "docker run --rm alpine true",
    "docker rm -f web",
    "docker exec web ls",
    "docker compose up -d",
    "docker compose config -o out.yml",
    "docker --context prod ps",
    "docker system prune -f",
    "docker image rm web",
    "kubectl delete pod api-1",
    "kubectl apply -f k8s/",
    "kubectl -n shop get pods",
    "kubectl get pods --server https://example.test --token t",
    "kubectl get --raw /api/v1/namespaces",
    "kubectl cluster-info dump --output-directory /tmp/x",
    "kubectl get pods --kubeconfig other.yaml",
    // Not a web read, or a read made into something else.
    "curl gopher://example.test/_data",
    "curl dict://example.test/d:word",
    "curl -s smtp://example.test",
    "curl -X get localhost:3000/health",
    "curl -H 'X-HTTP-Method-Override: DELETE' localhost:3000/items/4",
    // Runs code of the project.
    "npm test",
    "sleep 1 && npm test",
    "sleep $N"
  ])("does not read `%s` as looking only", (command) => {
    expect(isObserveOnlyShellCommand(command)).toBe(false);
  });

  it("leaves a probe outside the read-only verdict the permission and provenance planes use", () => {
    for (const command of ["curl -s localhost:3000/health", "docker ps", "kubectl get pods"]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });
});
