import { Resend } from 'resend';
import { Item } from './rssParser';

export async function sendBroadcastEmail(env: Env, subject: string, html: string): Promise<void> {
	const resend = new Resend(env.resend_api_key);
	const create_resp = await resend.broadcasts.create({
		name: subject,
		audienceId: env.audience_id,
		from: env.email_from,
		subject,
		html,
	});
	if (create_resp.error) {
		throw new Error(`Failed to create broadcast for ${subject}: ${JSON.stringify(create_resp.error)}`);
	}
	const broadcast_id = create_resp.data?.id;
	if (broadcast_id == undefined) {
		throw new Error('Broadcast ID was undefined after creation');
	}
	const send_resp = await resend.broadcasts.send(broadcast_id);
	if (send_resp.error) {
		throw new Error(`Failed to send broadcast for ${broadcast_id}: ${JSON.stringify(send_resp.error)}`);
	}
}

export type EmailPayload = {
	from: string;
	to: string[];
	subject: string;
	html: string;
};

export async function sendBatchEmail(batch: EmailPayload[], env: Env): Promise<void> {
	if (batch.length === 0) {
		console.log('sendBatchEmail: No emails to send.');
		return;
	}
	console.log(`sendBatchEmail: Sending batch of ${batch.length} emails.`);
	const resend = new Resend(env.resend_api_key);
	const { data, error } = await resend.batch.send(batch);
	if (error) {
		throw new Error(`Failed to send batch email: ${JSON.stringify(error)}`);
	}
	console.log('Batch email sent successfully:', data);
}

function buildEmailBody(item: Item, includeUnsubscribe: boolean, baseUrl: string): string {
	const content = `<h1>${item.title}</h1>${item.description || ''}<p><a href="${item.link}">Read more</a></p>`;
	const unsubscribeSection = includeUnsubscribe
		? `<hr><p><small>If you want to unsubscribe, <a href="${baseUrl}/unsubscribe?email={{{EMAIL}}}">click here</a>.</small></p>`
		: '';
	return content + unsubscribeSection;
}

export async function sendItem(item: Item, env: Env, only_owner: boolean): Promise<void> {
	const subject = item.title;
	if (!env.WORKER_URL) throw new Error('WORKER_URL is not configured');
	const baseUrl = env.WORKER_URL;

	if (only_owner) {
		const recipients = [env.owner_email];
		const batch = recipients.map((to) => ({
			from: env.email_from,
			to: [to],
			subject,
			html: buildEmailBody(item, false, baseUrl),
		}));

		await sendBatchEmail(batch, env);
		console.log(`sendItem: Sent post "${item.title}" to ${recipients.length} recipients.`);
	} else {
		const body = buildEmailBody(item, true, baseUrl);
		await sendBroadcastEmail(env, subject, body);
	}
}
