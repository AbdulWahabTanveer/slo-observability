Playground only. Each file holds the webhook URL for one Alertmanager receiver, pointing at the local
sink. In a real cluster these come from a Secret mounted at /etc/alertmanager/secrets, never from Git.
