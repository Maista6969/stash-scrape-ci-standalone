ARG STASH_TAG=v0.32.1
FROM docker.io/stashapp/stash:${STASH_TAG}

RUN apk add --no-cache python3 py3-pip

# baked in so the common scrapers work without a runtime install; anything else goes through
# py_common's ensure_requirements, which pip-installs into the scrapers folder on the /config volume
COPY python-requirements-baseline.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --break-system-packages -r /tmp/requirements.txt && rm /tmp/requirements.txt

# config, database and scrapers all live on the /config volume; USER because the container runs as
# a uid with no passwd entry and Stash's cgo-less user.Current() panics without it
ENV STASH_CONFIG_FILE=/config/config.yml \
    HOME=/config \
    USER=stash

CMD ["stash", "--nobrowser"]
