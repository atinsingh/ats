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
