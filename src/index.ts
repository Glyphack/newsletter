import { sendItem, sendEmail } from './cron';
import { parseRss } from './rssParser';
import { z } from 'zod';

const jsonHeaders = {
	'Content-Type': 'application/json',
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type',
};

const subscribeBody = z.object({
	email: z.string().email(),
});

const RSS_URL = 'https://glyphack.com/index.xml';

interface SentPost {
	id: number;
	link: string;
	sent_to_owner: number;
	sent_to_subscribers: number;
}

interface Subscriber {
	id: number;
	email: string;
	created_at: string;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		if (request.method === 'OPTIONS') {
			return new Response(null, { headers: jsonHeaders });
		}
		const url = new URL(request.url);

		if (url.pathname === '/subscribe' && request.method === 'POST') {
			try {
				const { email } = subscribeBody.parse(await request.json());
				if (!email || typeof email !== 'string') throw new Error();
				const now = new Date().toISOString();
				await env.DB.prepare(`INSERT INTO subscribers (email, created_at) VALUES (?, ?);`).bind(email, now).run();
				return new Response(JSON.stringify({ success: true }), {
					status: 201,
					headers: jsonHeaders,
				});
			} catch (err: any) {
				if (err && err.message.includes('UNIQUE constraint failed')) {
					return new Response(JSON.stringify({ success: true, error: 'Email already subscribed' }), {
						status: 200,
						headers: jsonHeaders,
					});
				}
				return new Response(JSON.stringify({ error: 'Invalid request' }), {
					status: 400,
					headers: jsonHeaders,
				});
			}
		}
		return new Response('Not Found', { status: 404 });
	},
	async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
		const response = await fetch(RSS_URL);
		const xml = await response.text();
		const rss = parseRss(xml);

		for (const item of rss.channel.items) {
			const selectQuery = 'SELECT id, sent_to_owner FROM sent_posts WHERE link = ?';
			const already_seen = await env.DB.prepare(selectQuery).bind(item.link).first<SentPost>();
			if (already_seen === null) {
				await env.DB.prepare('INSERT INTO sent_posts (link, sent_to_owner) VALUES (?, 0)').bind(item.link).run();
				await sendEmail(
					env.owner_email,
					item.title,
					`<h1>${item.title}</h1>${item.description || ''}<p><a href="${item.link}">Read more</a></p>`,
					env,
				);
				await env.DB.prepare('UPDATE sent_posts SET sent_to_owner = 1 WHERE link = ?').bind(item.link).run();
				continue;
			}
			if (already_seen.sent_to_subscribers === 1) return;
			// first send the post to owner then to subs
			if (already_seen.sent_to_owner === 1) {
				await sendItem(item, env, false);
				await env.DB.prepare('UPDATE sent_posts SET sent_to_subscribers = 1 WHERE link = ?').bind(item.link).run();
				continue;
			}
			sendItem(item, env, true);
			await env.DB.prepare('UPDATE sent_posts SET sent_to_owner = 1 WHERE link = ?').bind(item.link).run();
		}
	},
} satisfies ExportedHandler<Env>;
