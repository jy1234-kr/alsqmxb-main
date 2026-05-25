import { Innertube } from 'youtubei.js';

async function test() {
  const yt = await Innertube.create({ gl: 'KR', hl: 'ko' });
  const channel = await yt.getChannel('UCWo15mC_r2H1B7lE8i-y3Aw'); // Some channel
  
  const videos = await channel.getVideos();
  console.log('Videos:', videos.videos.length);
  
  if (videos.memo && videos.memo.get('FeedFilterChipBar')) {
      const chipBar = videos.memo.get('FeedFilterChipBar')[0];
      console.log('Chips found:', chipBar.contents.map(c => c.text));
      
      const popularChip = chipBar.contents.find(c => c.text === 'Popular' || c.text === '인기순');
      if (popularChip) {
          console.log('Popular token:', popularChip.endpoint.payload.continuation || popularChip.endpoint.payload.token || popularChip.endpoint.payload);
      }
  } else {
      console.log('No chips found. Logging keys:', Object.keys(videos));
      if (videos.header) console.log('Header:', videos.header);
  }
}

test().catch(console.error);
