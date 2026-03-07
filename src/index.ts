import { sendItem, sendBatchEmail } from './cron';
import { parseRss } from './rssParser';
import { z } from 'zod';
import { CreateContactResponse, RemoveContactsResponse, Resend } from 'resend';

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

// DB Models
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
	ip_address?: string;
}

async function handleSubscribe(request: Request, env: Env): Promise<Response> {
	const { email } = subscribeBody.parse(await request.json());
	if (!email || typeof email !== 'string') throw new Error('Invalid email provided');
	const now = new Date().toISOString();
	const ipAddress = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';
	try {
		await Promise.all([env.DB.prepare(`INSERT INTO subscribers (email, created_at, ip_address) VALUES (?, ?, ?);`).bind(email, now, ipAddress).run()]);
	} catch (err: any) {
		if (err && err.message.includes('UNIQUE constraint failed')) {
			return new Response(JSON.stringify({ success: true, error: 'Email already subscribed' }), {
				status: 200,
				headers: jsonHeaders,
			});
		}
		throw err; // Re-throw other database errors
	}

	const resend = new Resend(env.resend_api_key);
	let response: CreateContactResponse = await resend.contacts.create({
		email,
		unsubscribed: false,
		audienceId: env.audience_id,
	});
	if (response.error) {
		throw new Error(`resend.contacts.create failed for ${email} ${JSON.stringify(response.error)}`);
	}

	const { error: segmentError } = await resend.contacts.segments.add({
		email,
		segmentId: env.audience_id,
	});
	if (segmentError) {
		throw new Error(`Failed to add contact to segment: ${JSON.stringify(segmentError)}`);
	}

	return new Response(JSON.stringify({ success: true }), {
		status: 201,
		headers: jsonHeaders,
	});
}

async function handleUnsubscribe(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);
	const email = url.searchParams.get('email');
	if (!email || typeof email !== 'string') throw new Error('Invalid email provided');

	await env.DB.prepare(`DELETE FROM subscribers WHERE email = ?;`).bind(email).run();
	const resend = new Resend(env.resend_api_key);
	let response: RemoveContactsResponse = await resend.contacts.remove({
		email,
		audienceId: env.audience_id,
	});
	if (response.error) {
		throw new Error(`Failed to remove contact from Resend: ${JSON.stringify(response.error)}`);
	}
	return new Response('Unsubscribed successfully.', {
		status: 200,
		headers: { 'Content-Type': 'text/plain' },
	});
}

async function handleTest(request: Request, env: Env): Promise<Response> {
	if (!env.test_password) {
		return new Response('Not Found', { status: 404 });
	}
	const url = new URL(request.url);
	const password = url.searchParams.get('password');
	if (!password || password !== env.test_password) {
		return new Response('Unauthorized', { status: 401 });
	}

	const response = await fetch(RSS_URL);
	const xml = await response.text();
	const rss = parseRss(xml);
	const latestItem = rss.channel.items[0];
	if (!latestItem) {
		return new Response('No posts found in RSS feed', { status: 404 });
	}

	await sendItem(latestItem, env, true);
	return new Response(JSON.stringify({ success: true, post: latestItem.title }), {
		status: 200,
		headers: jsonHeaders,
	});
}

async function handleScheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
	const response = await fetch(RSS_URL);
	const xml = await response.text();
	const rss = parseRss(xml);
	const selectQuery = 'SELECT id, link, sent_to_owner, sent_to_subscribers FROM sent_posts';
	const current_posts = await env.DB.prepare(selectQuery).all<SentPost>();

	for (const item of rss.channel.items) {
		console.log(`processing ${item.link}`);
		const already_seen = current_posts.results.find((current_post) => {
			return current_post.link == item.link;
		});
		// First send to owner
		if (already_seen === undefined) {
			console.log('sending post to owner');
			await sendItem(item, env, true);
			await env.DB.prepare('INSERT INTO sent_posts (link, sent_to_owner, sent_to_subscribers) VALUES (?, 1, 0)').bind(item.link).run();
			continue;
		}
		// Already sent
		if (already_seen.sent_to_subscribers === 0) {
			console.log('sending post to subscribers');
			await sendItem(item, env, false);
			await env.DB.prepare('UPDATE sent_posts SET sent_to_subscribers = 1 WHERE link = ?').bind(item.link).run();
			continue;
		}
	}
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		if (request.method === 'OPTIONS') {
			return new Response(null, { headers: jsonHeaders });
		}
		const url = new URL(request.url);

		if (url.pathname === '/subscribe' && request.method === 'POST') {
			try {
				return await handleSubscribe(request, env);
			} catch (err: any) {
				console.error('Error in handleSubscribe:', err);
				return new Response(JSON.stringify({ error: 'Internal server error' }), {
					status: 500,
					headers: jsonHeaders,
				});
			}
		}
		if (url.pathname === '/test' && request.method === 'GET') {
			try {
				return await handleTest(request, env);
			} catch (err: any) {
				console.error('Error in handleTest:', err);
				return new Response(JSON.stringify({ error: 'Internal server error' }), {
					status: 500,
					headers: jsonHeaders,
				});
			}
		}
		if (url.pathname === '/unsubscribe' && request.method === 'GET') {
			try {
				return await handleUnsubscribe(request, env);
			} catch (err: any) {
				console.error('Error in handleUnsubscribe:', err);
				return new Response('Error processing unsubscribe.', {
					status: 500,
					headers: { 'Content-Type': 'text/plain' },
				});
			}
		}
		return new Response('Not Found', { status: 404 });
	},
	async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
		await handleScheduled(controller, env, ctx);
	},
} satisfies ExportedHandler<Env>;
