FROM debian:bookworm-slim
RUN printf 'postfix postfix/mailname string mail.relay360.test\npostfix postfix/main_mailer_type select Internet Site\n' | debconf-set-selections \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postfix \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --no-create-home fixture \
    && newaliases
COPY config/postfix/main.cf /etc/postfix/main.cf
# Use the distribution's service definitions; disable smtpd chroot for local user lookup.
RUN sed -i 's/^smtp      inet  n       -       y/smtp      inet  n       -       n/' /etc/postfix/master.cf
EXPOSE 25
STOPSIGNAL SIGTERM
CMD ["postfix", "start-fg"]
