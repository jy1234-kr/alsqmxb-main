const fs = require('fs');

async function test() {
  const channelId = 'UCX6OQ3DkcsbYNE6H8uQQuVA'; // MrBeast

  const res1 = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=AIzaSyDDXC4-EMYGb8nPQCA5GKnUNtoNQXWZ0uE`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      context: { client: { hl: 'ko', gl: 'KR', clientName: 'WEB', clientVersion: '2.20240320.00.00' } },
      browseId: channelId,
      params: 'EgZ2aWRlb3PyBgQKAjoA' // Videos Tab Latest
    })
  });
  const data1 = await res1.json();
  
  let popularToken = null;
  function findPopularToken(obj) {
      if (popularToken) return;
      if (!obj || typeof obj !== 'object') return;
      if (obj.chipViewModel && (obj.chipViewModel.text === '인기순' || obj.chipViewModel.text === 'Popular')) {
          if (obj.chipViewModel.tapCommand && obj.chipViewModel.tapCommand.innertubeCommand && obj.chipViewModel.tapCommand.innertubeCommand.continuationCommand) {
              popularToken = obj.chipViewModel.tapCommand.innertubeCommand.continuationCommand.token;
          }
      }
      for (const key in obj) {
          findPopularToken(obj[key]);
      }
  }
  
  findPopularToken(data1);
  console.log('Token:', popularToken);
  
  if (popularToken) {
      const res2 = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=AIzaSyDDXC4-EMYGb8nPQCA5GKnUNtoNQXWZ0uE`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: { client: { hl: 'ko', gl: 'KR', clientName: 'WEB', clientVersion: '2.20240320.00.00' } },
          continuation: popularToken
        })
      });
      const data2 = await res2.json();
      
      let videos = [];
      JSON.stringify(data2, (key, val) => {
        if ((key === 'videoRenderer' || key === 'gridVideoRenderer' || key === 'richItemRenderer') && val.title && val.title.runs) {
            videos.push(val.title.runs[0].text);
        } else if (val && val.content && val.content.videoRenderer && val.content.videoRenderer.title) {
            videos.push(val.content.videoRenderer.title.runs[0].text);
        }
        return val;
      });
      console.log('Popular Videos:', videos.slice(0, 3));
  }
}

test();
