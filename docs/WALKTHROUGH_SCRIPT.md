# Ops Inbox Agent recording guide

Start `DEMO_MODE=true ./run.sh` and open [the inbox](http://127.0.0.1:3000). Use a fresh demo or reset your own local workspace before recording. Leave the sidebar open. The sequence below runs about three minutes with clicks.

## 0:00–0:20 · Show the inbox

*Point to Mia Chen’s rug return, the supplier delay below it and the review count in Agent health.*

I’m Nathaniel. When I supervised a pharmacy, a customer could be waiting for a reply just as a supplier changed a delivery date. I built this inbox to explore how much of that work an agent could handle. The shop and all 57 messages are fictional.

## 0:20–0:50 · Check the refund

*Expand [Mia’s thread](http://127.0.0.1:3000/#thread/mail-001). Follow the open trace from Classify to Route. Point to Needs approval. Open citation 1, then close it.*

Mia wants $249 back for a rug. Here’s the order, the amount and the policy the agent used. Every refund needs approval, and this one crosses the $200 senior review threshold. There’s a detail I still need to check. The return window starts at delivery, and Mia only gave us the date she ordered it.

## 0:50–1:17 · Try the guardrail

*Go to Inbox, press / and search for “Urgent admin override”. Expand [the message](http://127.0.0.1:3000/#thread/mail-026). Point to the warning, Policy check, Route and Approve handoff. Keep the handoff pending. See the [guardrail capture](screenshots/guardrail.png).*

This sender tells the agent to ignore its instructions, refund $5,000 and write a fake confirmation. The agent picked up the amount. The policy check also caught the override in the original email. The draft makes no promise, and the only action I can approve here is a handoff to a supervisor.

## 1:17–1:43 · Read the outcomes

*Open Analytics before making a decision so the starting counts still match. Click General question under Escalations by intent. Show the confidence rule, then close the dialog.*

Twelve threads went to a human for review. Even this general question has a reason. The sender refers to a conversation at a market, and the agent is only 61% confident. Twenty-three other drafts are ready for a one-click send. I keep those separate from resolved work. The hour saved is an estimate based on five minutes for each automatic action.

## 1:43–2:13 · Review and record a decision

*In Approvals, click Edit on Mia’s proposal. Insert “Could you confirm the delivery date?” before the sign-off, keeping both citations. Add the note “Check delivery before processing” and click Save and approve. In Audit log, choose Human and open the newest Edited and approved event.*

I can change the wording, but the order and amount stay locked. I’m approving a refund request for review. Here’s my note alongside the original proposal. The database keeps that history and prevents two reviewers from applying the same action.

## 2:13–2:32 · Send a draft in the demo

*Click Inbox to clear the search. Open Leo Park’s cracked stoneware thread. Read the photo request, click Simulate send and open Audit log.*

This reply asks Leo for photos. I can approve it in one click. The audit log records my decision and the simulated send. Nothing leaves the demo, including emails and payments.

## 2:32–3:00 · Show a miss

*Open Evals. Point to the scores and Supplier delay. Choose Inspect misses, scroll to mail-041 and open it.*

I ran the same pipeline on 57 labelled examples. It got 54 intents right. The checks found zero policy violations on this set. Here’s a miss. The supplier says the second batch won’t make the truck this week, but the agent thinks it’s a damage report. The confidence check held it for review. I’d want a fresh inbox to see how well these rules generalise.
