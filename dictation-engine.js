(function(root){
'use strict';
const CONTRACTIONS={
 "i'm":["i","am"],"im":["i","am"],"you're":["you","are"],"youre":["you","are"],
 "we're":["we","are"],"they're":["they","are"],"theyre":["they","are"],
 "he's":["he","is"],"hes":["he","is"],"she's":["she","is"],"shes":["she","is"],
 "it's":["it","is"],"that's":["that","is"],"thats":["that","is"],"there's":["there","is"],
 "here's":["here","is"],"what's":["what","is"],"who's":["who","is"],"where's":["where","is"],
 "how's":["how","is"],"let's":["let","us"],"lets":["let","us"],
 "can't":["can","not"],"cant":["can","not"],"cannot":["can","not"],"won't":["will","not"],"wont":["will","not"],
 "don't":["do","not"],"dont":["do","not"],"doesn't":["does","not"],"doesnt":["does","not"],
 "didn't":["did","not"],"didnt":["did","not"],"isn't":["is","not"],"isnt":["is","not"],
 "aren't":["are","not"],"arent":["are","not"],"wasn't":["was","not"],"wasnt":["was","not"],
 "weren't":["were","not"],"werent":["were","not"],"haven't":["have","not"],"havent":["have","not"],
 "hasn't":["has","not"],"hadn't":["had","not"],"wouldn't":["would","not"],"shouldn't":["should","not"],
 "couldn't":["could","not"],"mustn't":["must","not"],"i've":["i","have"],"ive":["i","have"],
 "we've":["we","have"],"they've":["they","have"],"you've":["you","have"],
 "i'll":["i","will"],"ill":["i","will"],"you'll":["you","will"],"youll":["you","will"],
 "we'll":["we","will"],"they'll":["they","will"],"he'll":["he","will"],"she'll":["she","will"],
 "it'll":["it","will"],"there'll":["there","will"],"i'd":["i","would"],"you'd":["you","would"],
 "we'd":["we","would"],"they'd":["they","would"],
 "y'all":["you","all"],"yall":["you","all"],
 "gonna":["going","to"],"wanna":["want","to"],"gotta":["got","to"],
 "kinda":["kind","of"],"sorta":["sort","of"],"outta":["out","of"],
 "coulda":["could","have"],"woulda":["would","have"],"shoulda":["should","have"],
 "lemme":["let","me"],"gimme":["give","me"]
};
const PAST_PARTICIPLES=new Set(['been','gone','done','seen','known','given','taken','made','said','told','written','read','left','felt','found','kept','held','heard','brought','bought','thought','taught','caught','built','sent','spent','lost','won','driven','eaten','fallen','broken','chosen','spoken','forgotten','grown','shown','thrown','worn','begun','become','come','run','paid','put','cut','set','met','got']);
function isPastParticiple(token){
 const word=token?token.normalized:'';
 return PAST_PARTICIPLES.has(word)||(word.length>4&&word.endsWith('ed'));
}
function normalizeRaw(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[’‘\x60]/g,"'").replace(/[‐‑‒–—]/g,'-');}
function lexicalTokens(value){
 const source=String(value||''),matches=source.matchAll(/[a-z0-9]+(?:['’\x60][a-z0-9]+)*/gi);
 const sentenceEnds=[],endRx=/[.!?]+/g;let endMatch;
 while((endMatch=endRx.exec(source))!==null)sentenceEnds.push(endMatch.index+endMatch[0].length);
 const lineStarts=[0];for(let i=0;i<source.length;i++)if(source[i]==='\n')lineStarts.push(i+1);
 const result=[];
 for(const match of matches){
  const start=match.index;let sentence=1;for(const mark of sentenceEnds){if(mark<=start)sentence++;else break;}
  let line=0;for(const pos of lineStarts){if(pos<=start)line++;else break;}
  result.push({text:match[0],normalized:normalizeRaw(match[0]).replace(/[^a-z0-9']/g,''),index:result.length,start:start,end:start+match[0].length,line:line,sentence:sentence,source:source});
 }
 return result;
}
function expandToken(token,nextToken){
 const key=token.normalized,following=nextToken&&nextToken.normalized;
 const pronoun=key.replace(/'s$/,"").replace(/'d$/,"");
 if(["he's","she's","it's","that's","there's","here's","what's","who's","where's","how's"].includes(key)&&isPastParticiple(nextToken))return [pronoun,"has"];
 if(["he'd","she'd","it'd","that'd","there'd","you'd","we'd","they'd","i'd"].includes(key)&&isPastParticiple(nextToken))return [pronoun,"had"];
 return CONTRACTIONS[key]?CONTRACTIONS[key].slice():[key.replace(/'/g,'')];
}
function levenshtein(a,b){
 const rows=a.length+1,cols=b.length+1,dp=Array.from({length:rows},()=>new Array(cols).fill(0));
 for(let i=0;i<rows;i++)dp[i][0]=i;for(let j=0;j<cols;j++)dp[0][j]=j;
 for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){const cost=a[i-1]===b[j-1]?0:1;dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+cost);}
 let i=a.length,j=b.length;const expected=[],typed=[];
 while(i>0||j>0){
  if(i>0&&j>0){const cost=a[i-1]===b[j-1]?0:1;if(dp[i][j]===dp[i-1][j-1]+cost){if(cost===0){expected.push({type:'same',text:a[i-1]});typed.push({type:'same',text:b[j-1]});}else{expected.push({type:'missing',text:a[i-1]});typed.push({type:'extra',text:b[j-1]});}i--;j--;continue;}}
  if(i>0&&dp[i][j]===dp[i-1][j]+1){expected.push({type:'missing',text:a[i-1]});i--;continue;}
  if(j>0){typed.push({type:'extra',text:b[j-1]});j--;}
 }
 return {expected:expected.reverse(),typed:typed.reverse(),distance:dp[a.length][b.length]};
}
function isLikelySpellingError(a,b){if(!a||!b)return false;const d=levenshtein(a,b).distance;return d>0&&d<=(a.length>=7?2:1);}
function makeExpanded(tokens){
 const result=[];tokens.forEach(function(token,index){const parts=expandToken(token,tokens[index+1]);parts.forEach((part,partIndex)=>result.push({value:part,parent:token.index,part:partIndex,partCount:parts.length,token:token}));});return result;
}
function sentenceText(source,token){
 const rx=/[.!?\n]/g;let start=0,end=source.length,match;
 while((match=rx.exec(source))!==null){if(match.index<token.start)start=match.index+1;else{end=match.index;break;}}
 return source.slice(start,end).trim();
}
function contextFor(source,token,typedSource,typedToken){
 const expectedSentence=sentenceText(source,token);
 const sentenceStart=source.indexOf(expectedSentence,Math.max(0,token.start-expectedSentence.length-2));
 const relativeStart=sentenceStart>=0?token.start-sentenceStart:-1;
 const marker=relativeStart>=0?expectedSentence.slice(0,relativeStart)+'⟦'+token.text+'⟧'+expectedSentence.slice(relativeStart+token.text.length):source.slice(Math.max(0,token.start-90),token.start)+'⟦'+token.text+'⟧'+source.slice(token.end,Math.min(source.length,token.end+100));
 const typedParts=String(typedSource||'').split(/[.!?\n]+/);
 const typedSentence=typedToken?sentenceText(typedSource,typedToken):(typedParts[Math.max(0,token.sentence-1)]||'').trim();
 return {line:token.line,sentence:token.sentence,wordPosition:token.index+1,referenceSentence:expectedSentence,referenceContext:marker.trim(),typedSentence:typedSentence,before:source.slice(Math.max(0,token.start-55),token.start).trim(),after:source.slice(token.end,Math.min(source.length,token.end+65)).trim()};
}
function compare(expectedText,typedText){
 const reference=String(expectedText||''),answer=String(typedText||''),expected=lexicalTokens(reference),typed=lexicalTokens(answer);
 const ex=makeExpanded(expected),ac=makeExpanded(typed),rows=ex.length+1,cols=ac.length+1,dp=Array.from({length:rows},()=>new Array(cols).fill(0));
 for(let i=0;i<rows;i++)dp[i][0]=i;for(let j=0;j<cols;j++)dp[0][j]=j;
 for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){
  const same=ex[i-1].value===ac[j-1].value,spelling=!same&&isLikelySpellingError(ex[i-1].value,ac[j-1].value),sub=same?0:(spelling?0.55:1.35);
  dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+sub);
 }
 let i=ex.length,j=ac.length;const aligned=[];
 while(i>0||j>0){
  if(i>0&&j>0){
   const same=ex[i-1].value===ac[j-1].value,spelling=!same&&isLikelySpellingError(ex[i-1].value,ac[j-1].value),sub=same?0:(spelling?0.55:1.35);
   if(Math.abs(dp[i][j]-(dp[i-1][j-1]+sub))<0.0001){aligned.push({kind:same?'same':(spelling?'spelling':'wrong'),expected:ex[i-1],actual:ac[j-1]});i--;j--;continue;}
  }
  if(i>0&&dp[i][j]===dp[i-1][j]+1){aligned.push({kind:'missing',expected:ex[i-1],actual:null});i--;continue;}
  if(j>0){aligned.push({kind:'extra',expected:null,actual:ac[j-1]});j--;}
 }
 aligned.reverse();
 const states=new Map();expected.forEach(token=>states.set(token.index,{token:token,parts:expandToken(token).length,matched:0,spelling:false,wrong:false,missing:0,actualTokens:new Set()}));
 aligned.forEach(item=>{if(!item.expected)return;const state=states.get(item.expected.parent);if(item.kind==='same'){state.matched++;if(item.actual)state.actualTokens.add(item.actual.parent);}else if(item.kind==='spelling'){state.matched+=0.5;state.spelling=true;if(item.actual)state.actualTokens.add(item.actual.parent);}else if(item.kind==='wrong'){state.wrong=true;if(item.actual)state.actualTokens.add(item.actual.parent);}else if(item.kind==='missing')state.missing++;});
 const operations=[],emitted=new Set(),emittedTyped=new Set();
 aligned.forEach(function(item){if((item.kind==='spelling'||item.kind==='wrong')&&item.actual)emittedTyped.add(item.actual.parent);});
 aligned.forEach((item,index)=>{
  if(item.kind==='same')return;
  if(item.kind==='missing'&&item.expected){
   const token=item.expected.token,state=states.get(item.expected.parent);if(emitted.has(token.index))return;emitted.add(token.index);
   if(state.parts>1&&state.matched>0){
    const apostrophe=token.text.indexOf("'"),suffix=apostrophe>=0?token.text.slice(apostrophe):token.text.slice(1),typedIndexes=Array.from(state.actualTokens);
    operations.push({kind:'partial-contraction',expected:token.text,actual:typedIndexes.map(k=>typed[k].text).join(' '),missingSuffix:suffix,expectedIndex:token.index,typedIndex:typedIndexes.length?typedIndexes[0]:null,position:contextFor(reference,token,answer,typedIndexes.length?typed[typedIndexes[0]]:null)});
   }else if(state.parts>1&&state.wrong&&state.actualTokens.size){
    return;
   }else operations.push({kind:'missing',expected:token.text,actual:null,expectedIndex:token.index,typedIndex:null,position:contextFor(reference,token,answer,null)});
   return;
  }
  if(item.kind==='extra'&&item.actual){
   const t=item.actual.token;if(emittedTyped.has(t.index))return;const nearest=expected.length?expected[Math.min(expected.length-1,Math.max(0,index))]:null;
   operations.push({kind:'extra',expected:null,actual:t.text,expectedIndex:nearest?nearest.index:null,typedIndex:t.index,position:nearest?contextFor(reference,nearest,answer,t):{line:t.line,sentence:t.sentence,referenceSentence:'',referenceContext:'',typedSentence:sentenceText(answer,t)}});
   return;
  }
  if((item.kind==='spelling'||item.kind==='wrong')&&item.expected&&item.actual){
   const right=item.expected.token,got=item.actual.token;if(emitted.has(right.index))return;emitted.add(right.index);
   emittedTyped.add(got.index);operations.push({kind:item.kind,expected:right.text,actual:got.text,expectedIndex:right.index,typedIndex:got.index,characterDiff:levenshtein(right.text,got.text),position:contextFor(reference,right,answer,got)});
  }
 });
 const counts={correct:0,spelling:0,wrong:0,missing:0,extra:0,partial:0,expectedWords:expected.length,typedWords:typed.length};let earned=0;
 states.forEach(state=>{
  if(state.parts===state.matched&&!state.spelling&&!state.wrong&&!state.missing){counts.correct++;earned++;}
  else if(state.parts>1&&state.matched>0&&state.missing>0){counts.partial++;earned+=state.matched/state.parts;}
  else if(state.spelling){counts.spelling++;earned+=0.5;}
  else if(state.wrong)counts.wrong++;else if(state.missing)counts.missing++;
 });
 counts.extra=operations.filter(op=>op.kind==='extra').length;earned=Math.max(0,earned-counts.extra*.25);
 const score=expected.length?Math.max(0,Math.min(100,Math.round(earned/expected.length*100))):(typed.length?0:100);
 return {expectedText:reference,typedText:answer,operations:operations,counts:counts,score:score,perfect:operations.length===0,expectedTokens:expected,typedTokens:typed};
}
root.AyshanDictationCore={compare:compare,tokenize:lexicalTokens,normalizeWord:value=>normalizeRaw(value).replace(/[^a-z0-9']/g,'')};
})(window);
