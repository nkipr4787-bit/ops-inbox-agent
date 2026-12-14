# Ops Inbox Agent

- Built a shared inbox with FastAPI and Next.js that sorts customer and supplier emails, extracts order details and drafts replies with links to store policies.
- Added human review for refunds and risky requests. Reviewers can see why the agent flagged a message, edit the reply and trace each decision in an append-only audit log.
- Tested the local agent on 57 synthetic emails. It classified 54 correctly and matched the expected action and approval rule on 54. The checks found no policy violations on that set.
