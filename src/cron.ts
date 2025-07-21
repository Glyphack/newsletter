import { Resend } from 'resend';
import { Item } from './rssParser';

export async function sendBroadcastEmail(env: Env, subject: string, html: string): Promise<void> {
	const resend = new Resend(env.resend_api_key);
	await resend.broadcasts.create({
		audienceId: 'dummy',
		from: env.email_from,
		subject,
		html,
	});
}

export type EmailPayload = {
	from: string;
	to: string[];
	subject: string;
	html: string;
};

export async function sendBatchEmail(batch: EmailPayload[], env: Env): Promise<boolean> {
	if (batch.length === 0) {
		console.log('sendBatchEmail: No emails to send.');
		return true;
	}
	console.log(`sendBatchEmail: Sending batch of ${batch.length} emails.`);
	try {
		const resend = new Resend(env.resend_api_key);
		const { data, error } = await resend.batch.send(batch);
		if (error) {
			console.error('Resend batch error:', error);
			return false;
		}
		console.log('Batch email sent successfully:', data);
		return true;
	} catch (error) {
		console.error('Error sending batch email:', error);
		return false;
	}
}

export async function sendItem(item: Item, env: Env, only_owner: boolean): Promise<void> {
	const subject = item.title;
	const body = `<h1>${item.title}</h1>${item.description || ''}<p><a href="${item.link}">Read more</a></p>`;

	let recipients: string[] = [];

	if (only_owner) {
		recipients.push(env.owner_email);
	} else {
		const { results } = await env.DB.prepare('SELECT email FROM subscribers').all<{ email: string }>();
		if (results) {
			recipients = results.map((row) => row.email);
		}
	}

	if (recipients.length === 0) {
		console.log(`sendItem: No recipients for post "${item.title}".`);
		return;
	}

	const batch = recipients.map((to) => ({
		from: env.email_from,
		to: [to],
		subject,
		html: body,
	}));

	const success = await sendBatchEmail(batch, env);

	if (success) {
		console.log(`sendItem: Sent post "${item.title}" to ${recipients.length} recipients.`);
	} else {
		console.error(`sendItem: Failed to send post "${item.title}" to ${recipients.length} recipients.`);
	}
}
