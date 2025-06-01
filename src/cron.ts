import { Resend } from 'resend';
import { Item } from './rssParser';

export async function sendEmail(to: string, subject: string, body: string, env: Env): Promise<boolean> {
	try {
		const resend = new Resend(env.resend_api_key);
		const postBody = {
			from: env.email_from,
			to: [to],
			subject,
			html: body,
		};
		// const { data, error } = await resend.emails.send(postBody);
		console.log(`Sending email "${subject}" to ${to}`);
		const error = null;
		if (error) {
			console.error('Resend error:', error);
			return false;
		}
		return true;
	} catch (error) {
		console.error('Error sending email:', error);
		return false;
	}
}

export async function sendItem(item: Item, env: Env, only_owner: boolean): Promise<void> {
	const subject = item.title;
	const body = `<h1>${item.title}</h1>${item.description || ''}<p><a href="${item.link}">Read more</a></p>`;

	if (only_owner) {
		const to = env.owner_email;
		const subject = item.title;
		const body = `<h1>${item.title}</h1>${item.description || ''}<p><a href="${item.link}">Read more</a></p>`;
		await sendEmail(to, subject, body, env);
		return;
	}

	const { results } = await env.DB.prepare('SELECT email FROM subscribers').all();
	if (!results) return;

	for (const row of results as { email: string }[]) {
		const to = row.email;
		await sendEmail(to, subject, body, env);
	}
}
