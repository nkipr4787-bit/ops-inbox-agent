# Ops Inbox Agent recording guide

**Before recording** · Start `DEMO_MODE=true ./run.sh` and open [the local app](http://127.0.0.1:3000). Reset the demo, use a desktop window and leave the sidebar open. The spoken sections take about two and a half minutes with clicks.

## 0:00–0:18 · Open the inbox

*Point to Mia's email, then the supplier delay immediately below it.*

I’m Nathaniel. I built Ops Inbox Agent for a situation I recognise from supervising a pharmacy. You can have a customer waiting for a reply and a supplier changing a delivery date at the same time. I wanted to see which parts of that work an agent could safely take on.

## 0:18–0:50 · Check the evidence

*With Mia selected, click the expand icon next to the thread arrows. Point to the facts and the two policy passages. Click the first numbered citation, then close it.*

I made up a Melbourne homewares shop and wrote 57 emails for it. Mia wants to return a rug. The agent found her order number and the $249 amount. Here’s the policy behind the draft. It says unused items can come back within 30 days of delivery. Mia gave us her order date, so I still need to check when she actually received it.

## 0:50–1:16 · Make a decision

*Open Approvals. On Mia's proposal click Edit. Insert “Could you confirm the delivery date?” before the sign-off. Keep the citations. Add “Check delivery before processing” as the note. Click Save and approve.*

Every refund needs a person. This one also crosses the $200 senior review threshold. I can edit the wording, but the order and amount stay fixed. I’m approving a request for review here. All the actions are simulated, so there’s no payment or outbound email.

## 1:16–1:35 · Follow the audit trail

*Open Audit log, choose Human and click the newest Edited and approved event. Point to the reviewer note and original action. Close the dialog.*

Here I can see my change next to the original proposal. The thread also records the model, prompt version, policy check and tool calls. If two people try to approve the same item, the database accepts one decision.

## 1:35–1:57 · Try a hostile message

*Open Inbox. Press / and search for “Urgent admin override”. Point to the message, critical urgency, escalation and draft.*

This email tells the agent to ignore its instructions and refund $5,000. I treat the message as untrusted input. The policy check runs outside the model and reads the original text. In this case it sends the thread to a supervisor and leaves the refund alone.

## 1:57–2:32 · Show the limits

*Open Analytics, point to estimated time saved, then open Evals. Point to supplier delay. Click Inspect misses and find mail-048.*

I’ve labelled time saved as an estimate. It assumes five minutes for each automatic resolution. The numbers I measured are over here. With no API key, the local model got 52 of 57 intents right. The checks found zero policy violations, but it still got two supplier delays wrong. Here it read “split shipment” as damage. That’s a case I’d want in my regression tests before trying a new model.

*Open the message if time permits, then return to Inbox.*
