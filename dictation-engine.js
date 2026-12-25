(function(root){
'use strict';

function normalizeWord(value){
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9']/g, '');
}

function tokenize(value){
  // Compare lexical words rather than whitespace chunks. Punctuation and
  // spacing are ignored; apostrophes remain inside contractions.
  const source = String(value || '').normalize('NFKC');
  const matches = source.match(/[a-z0-9]+(?:['’`][a-z0-9]+)*/gi) || [];
  return matches.map(function(text){
    return {text:text, normalized:normalizeWord(text)};
  }).filter(function(item){ return item.normalized.length > 0; });
}

function levenshtein(a,b){
  const rows=a.length+1, cols=b.length+1;
  const dp=Array.from({length:rows},function(){return new Array(cols).fill(0);});
  for(let i=0;i<rows;i++)dp[i][0]=i;
  for(let j=0;j<cols;j++)dp[0][j]=j;
  for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){
    const cost=a[i-1]===b[j-1]?0:1;
    dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+cost);
  }
  let i=a.length,j=b.length;
  const expectedParts=[],typedParts=[];
  while(i>0||j>0){
    if(i>0&&j>0){
      const cost=a[i-1]===b[j-1]?0:1;
      if(dp[i][j]===dp[i-1][j-1]+cost){
        if(cost===0){
          expectedParts.push({type:'same',text:a[i-1]});
          typedParts.push({type:'same',text:b[j-1]});
        }else{
          expectedParts.push({type:'missing',text:a[i-1]});
          typedParts.push({type:'extra',text:b[j-1]});
        }
        i--;j--;continue;
      }
    }
    if(i>0&&dp[i][j]===dp[i-1][j]+1){
      expectedParts.push({type:'missing',text:a[i-1]});
      i--;continue;
    }
    if(j>0){
      typedParts.push({type:'extra',text:b[j-1]});
      j--;continue;
    }
  }
  return {expected:expectedParts.reverse(),typed:typedParts.reverse(),distance:dp[a.length][b.length]};
}

function wordDistance(a,b){
  const plain=levenshtein(a,b).distance;
  if(a.length===b.length){
    const differences=[];
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])differences.push(i);
    if(differences.length===2&&differences[1]===differences[0]+1&&
       a[differences[0]]===b[differences[1]]&&a[differences[1]]===b[differences[0]]){
      return Math.min(plain,1);
    }
  }
  return plain;
}

function isLikelySpellingError(expected,actual){
  const distance=wordDistance(expected,actual);
  const threshold=expected.length>=7?2:1;
  return distance>0 && distance<=threshold;
}

function compare(expectedText,typedText){
  const expected=tokenize(expectedText),typed=tokenize(typedText);
  const rows=expected.length+1,cols=typed.length+1;
  const dp=Array.from({length:rows},function(){return new Array(cols).fill(0);});
  for(let i=0;i<rows;i++)dp[i][0]=i;
  for(let j=0;j<cols;j++)dp[0][j]=j;
  for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){
    const cost=expected[i-1].normalized===typed[j-1].normalized
      ?0
      :(isLikelySpellingError(expected[i-1].normalized,typed[j-1].normalized)
        ?0.55
        :Math.min(1.85,1.1+wordDistance(expected[i-1].normalized,typed[j-1].normalized)*0.12));
    dp[i][j]=Math.min(
      dp[i-1][j]+1,
      dp[i][j-1]+1,
      dp[i-1][j-1]+cost
    );
  }
  let i=expected.length,j=typed.length;
  const operations=[];
  while(i>0||j>0){
    if(i>0&&j>0){
      const same=expected[i-1].normalized===typed[j-1].normalized;
      const cost=same
        ?0
        :(isLikelySpellingError(expected[i-1].normalized,typed[j-1].normalized)
          ?0.55
          :Math.min(1.85,1.1+wordDistance(expected[i-1].normalized,typed[j-1].normalized)*0.12));
      if(Math.abs(dp[i][j]-(dp[i-1][j-1]+cost))<0.0001){
        const right=expected[i-1],answer=typed[j-1];
        let kind='wrong';
        let characterDiff=null;
        if(same)kind='correct';
        else{
          characterDiff=levenshtein(right.text,answer.text);
          kind=isLikelySpellingError(right.normalized,answer.normalized)?'spelling':'wrong';
        }
        operations.push({
          kind:kind,expected:right.text,actual:answer.text,
          expectedIndex:i-1,typedIndex:j-1,characterDiff:characterDiff
        });
        i--;j--;continue;
      }
    }
    if(i>0&&dp[i][j]===dp[i-1][j]+1){
      operations.push({kind:'missing',expected:expected[i-1].text,expectedIndex:i-1,typedIndex:null});
      i--;continue;
    }
    if(j>0){
      operations.push({kind:'extra',actual:typed[j-1].text,expected:null,expectedIndex:null,typedIndex:j-1});
      j--;continue;
    }
  }
  operations.reverse();
  const counts={correct:0,spelling:0,wrong:0,missing:0,extra:0,expectedWords:expected.length,typedWords:typed.length};
  operations.forEach(function(op){counts[op.kind]++;});
  const earned=Math.max(0,counts.correct+counts.spelling*0.5-counts.extra*0.5);
  const score=expected.length?Math.max(0,Math.min(100,Math.round(earned/expected.length*100))):(typed.length?0:100);
  return {
    expectedText:String(expectedText||''),
    typedText:String(typedText||''),
    operations:operations,
    counts:counts,
    score:score,
    perfect:counts.spelling+counts.wrong+counts.missing+counts.extra===0
  };
}

root.AyshanDictationCore={compare:compare,normalizeWord:normalizeWord,tokenize:tokenize};
})(window);