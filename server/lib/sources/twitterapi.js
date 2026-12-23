import { normalizeWhitespace } from '../utils.js';

function buildEndpoint(source, watcher) {
  const config = source.config || {};
  if (config.mode === 'trends') {
    const woeid = Number(config.woeid || 1);
    const count = Number(config.count || 30);
    return `https://api.twitterapi.io/twitter/trends?woeid=${woeid}&count=${count}`;
  }

  const template = config.queryTemplate || '{query}';
  const query = template.replaceAll('{query}', watcher.query);
  const queryType = config.queryType || 'Latest';
  return `https://api.twitterapi.io/twitter/tweet/advanced_search?query=${encodeURIComponent(query)}&queryType=${encodeURIComponent(queryType)}`;
}

export async function fetchTwitterItems({ source, watcher, settings }) {
  const key = process.env.HOT_MONITOR_SORSA_KEY?.trim();
  const config = source.config || {};
  const trends = config.mode === 'trends';
  let response;
  if (key) {
    // Keep the new key out of the settings returned to the dashboard.
    const headers = { ApiKey: key };
    if (trends) {
      const woeid = Number(config.woeid || 1);
      response = await fetch(`https://api.sorsa.io/v3/trends?woeid=${woeid}`, {
        headers, redirect: 'error'
      });
    } else {
      const query = (config.queryTemplate || '{query}').replaceAll('{query}', watcher.query);
      const order = config.queryType === 'Top' ? 'popular' : 'latest';
      response = await fetch('https://api.sorsa.io/v3/search-tweets', {
        method: 'POST',
        redirect: 'error',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, order })
      });
    }
  } else {
    if (!settings.twitterApiKey) {
      throw new Error('Twitter search requires HOT_MONITOR_SORSA_KEY or a TwitterAPI.io key');
    }
    response = await fetch(buildEndpoint(source, watcher), {
      headers: { 'x-api-key': settings.twitterApiKey }
    });
  }

  if (!response.ok) {
    throw new Error(`${key ? 'Sorsa' : 'twitterapi.io'} request failed: ${response.status}`);
  }

  const data = await response.json();
  if (trends) {
    const rows = data.trends || [];
    const selected = key ? rows.slice(0, Number(config.count || 30)) : rows;
    return selected.map((item, index) => ({
      externalId: `${source.id}_${index}_${item.name}`,
      title: normalizeWhitespace(item.name),
      url: `https://x.com/search?q=${encodeURIComponent(item.target?.query || item.query || item.name)}&src=trend_click`,
      snippet: normalizeWhitespace(item.meta_description || ''),
      publishedAt: null,
      sourceType: source.type,
      sourceName: source.name,
      author: '',
      metrics: {
        rank: key ? index + 1 : item.rank
      },
      raw: item
    }));
  }

  return (data.tweets || []).map((item) => ({
    externalId: item.id,
    title: normalizeWhitespace(item.full_text || item.text || '').slice(0, 120),
    url: key ? `https://x.com/i/status/${item.id}` : item.url,
    snippet: normalizeWhitespace(item.full_text || item.text || ''),
    publishedAt: item.created_at || item.createdAt || null,
    sourceType: source.type,
    sourceName: source.name,
    author: item.user?.username || item.author?.userName || item.author?.name || '',
    metrics: {
      likeCount: item.likes_count ?? item.likeCount ?? 0,
      retweetCount: item.retweet_count ?? item.retweetCount ?? 0,
      replyCount: item.reply_count ?? item.replyCount ?? 0,
      viewCount: item.view_count ?? item.viewCount ?? 0
    },
    raw: item
  }));
}
