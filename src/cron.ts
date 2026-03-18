import { Resend } from 'resend';
import { Item } from './rssParser';

export async function sendBroadcastEmail(env: Env, subject: string, html: string, segmentId: string): Promise<void> {
	const resend = new Resend(env.resend_api_key);
	const create_resp = await resend.broadcasts.create({
		name: subject,
		segmentId: segmentId,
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
	// Just create the broadcast for now
	// const send_resp = await resend.broadcasts.send(broadcast_id);
	// if (send_resp.error) {
	// 	throw new Error(`Failed to send broadcast for ${broadcast_id}: ${JSON.stringify(send_resp.error)}`);
	// }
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

export function buildEmailBody(item: Item): string {
	const content = `<h1>${item.title}</h1><p><a href="${item.link}">Read this on the blog</a></p>${item.description || ''}`;
	const unsubscribeSection = `<hr><p><small>If you want to unsubscribe, <a href="{{{RESEND_UNSUBSCRIBE_URL}}}">click here</a>.</small></p>`;
	return content + unsubscribeSection;
}

export async function sendToNewsletter(env: Env, item: Item): Promise<void> {
	await sendBroadcastEmail(env, item.title, buildEmailBody(item), env.audience_id);
}

export async function sendToOwner(env: Env, item: Item): Promise<void> {
	await sendBroadcastEmail(env, 'preview ' + item.title, buildEmailBody(item), env.only_me_segment_id);
}
