# Ops Inbox Agent

## Resume bullets

- Built a shared inbox with FastAPI and Next.js that sorts customer and supplier emails, extracts order details and drafts replies with links to store policies.
- Added human review for refunds and risky requests. Reviewers can see why the agent flagged a message, edit the reply and trace each decision in an append-only audit log.
- Evaluated the agent on 28 held-out synthetic emails after tuning on 57 development examples. It classified intent correctly on 24/28 (85.7%) and matched the expected action and approval rule on 22/28 (78.6%). The checks found no policy violations on the held-out set.

## Cover letter or DM

I built Ops Inbox Agent, a shared-inbox assistant that drafts replies backed by a business's own policies, holds refunds and other risky actions for a person to approve, and keeps an audit trail of every decision.
