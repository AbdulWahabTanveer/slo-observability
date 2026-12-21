# Security

Please report vulnerabilities privately through GitHub's **Report a vulnerability** (Security tab), not in a public issue. You will get a reply within a few days.

Nothing in this repository is secret. Alertmanager receiver URLs are read from files (`url_file`) that a real deployment mounts from a Secret; the files in `playground/secrets` point at a local sink and are safe to publish.
