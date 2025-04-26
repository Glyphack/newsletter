import { XMLParser } from 'fast-xml-parser';

export interface Rss {
  channel: Channel;
}

export interface Channel {
  title: string;
  link: string;
  description: string;
  generator?: string;
  language?: string;
  lastBuildDate?: string;
  items: Item[];
}

export interface Item {
  title: string;
  link: string;
  pubDate?: string;
  guid?: string;
  description?: string;
}

export function parseRss(xml: string): Rss {
  const parser = new XMLParser({ ignoreAttributes: false });
  const parsed = parser.parse(xml);
  const channel = parsed?.rss?.channel;
  if (!channel) {
    throw new Error('Invalid RSS feed: <channel> not found');
  }

  const rawItems = Array.isArray(channel.item) ? channel.item : [channel.item];
  const items: Item[] = rawItems.map((it: any) => ({
    title: it.title ?? '',
    link: it.link ?? '',
    pubDate: it.pubDate,
    guid: it.guid,
    description: it.description,
  }));

  return {
    channel: {
      title: channel.title ?? '',
      link: channel.link ?? '',
      description: channel.description ?? '',
      generator: channel.generator,
      language: channel.language,
      lastBuildDate: channel.lastBuildDate,
      items,
    },
  };
}
