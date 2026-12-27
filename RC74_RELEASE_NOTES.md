# RC74 fixes

- Main page script had a syntax error, so no control on it worked.
- Main page requests now send the CSRF token; "/" redirects to sign-in.
- CSP no longer blocks the portal's buttons.
- deploy.sh enables reference books/uploads for the owner and sets default_sni for IP-only HTTPS.
- Registration is closed unless ALLOW_REGISTRATION=true.
- API status chip no longer reports "not ready" in database mode.

Not verified: live run with PostgreSQL, Gemini, Docker, browser end-to-end, PowerPoint export test (dependencies could not be installed).
