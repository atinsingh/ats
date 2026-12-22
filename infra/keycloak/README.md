# Keycloak for local sign-in (IATS-219)

Insyght signs people in with self-hosted Keycloak (decision 2026-11-30). This folder holds the
`insyght` realm that `infra/docker/docker-compose.yml` imports on first start.

The realm has:
- realm roles matching the platform roles (`TENANT_ADMIN`, `RECRUITER`, and the rest);
- a public PKCE client, `insyght-recruiter-web`, for the recruiter app on localhost:3000 and 3001;
- a `tenant_id` user attribute (a UUID, editable by admins only) that goes into every token. The
  services read the firm from this claim and nothing else.

No users or passwords are committed. Self-registration is off.

## Run it

```sh
docker compose -f infra/docker/docker-compose.yml up -d keycloak
# Admin console: http://localhost:8180  (admin user from KEYCLOAK_ADMIN / KEYCLOAK_ADMIN_PASSWORD)
```

Point the services at it:

```sh
export JOBOCATE_OIDC_ISSUER=http://localhost:8180/realms/insyght
```

## Add a local user

In the admin console, open realm **insyght** and go to **Users**, then **Add user**. Then:
1. Set **Firm (tenant) ID** to the firm's UUID.
2. Under **Credentials**, set a password.
3. Under **Role mapping**, assign `RECRUITER` and/or `TENANT_ADMIN`.

## Hosted environments

A hosted service refuses to start without `JOBOCATE_OIDC_ISSUER`, and the issuer must be https
(see `HostedEnvironmentGuard`). Running Keycloak in production needs its own database, TLS,
backups, upgrades and an admin password kept in a secret store. That is a separate story.

## Sign-in look (IATS-269)

The realm uses the `insyght` login theme in `themes/insyght/login`. It extends Keycloak's
`keycloak.v2` theme and replaces only the page frame (`template.ftl`), the wording
(`messages/messages_en.properties`) and the look (`resources/css/insyght.css`). Colours mirror
`packages/ui/src/styles/tokens.css`; Inter is served from the theme (SIL OFL, see
`resources/fonts/Inter-OFL.txt`), so the sign-in page makes no calls to font or CDN hosts.

Company sign-in (Okta, Entra ID, Google Workspace; FR-2.8) is not configured. Once a realm has an
identity provider, its button appears under "Or continue with your company login" without
theme changes.

Keycloak caches themes when it runs with `start`. After changing the theme, recreate the
container (`docker compose ... up -d --force-recreate keycloak`). A plain restart keeps Keycloak's
gzip copies in `/opt/keycloak/data/tmp/kc-gzip-cache` and serves the old CSS.

An existing realm keeps its settings, because `--import-realm` only imports a realm on first
start. To switch an existing local realm, set Login theme to `insyght` under Realm settings,
then Themes, in the admin console.
