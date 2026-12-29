(function(root){
'use strict';
const C={
 "you're":["you","are"],"youre":["you","are"],"we're":["we","are"],"were":["we","are"],"they're":["they","are"],"theyre":["they","are"],
 "i'm":["i","am"],"im":["i","am"],"it's":["it","is"],"its":["it","is"],"he's":["he","is"],"hes":["he","is"],"she's":["she","is"],"shes":["she","is"],
 "that's":["that","is"],"thats":["that","is"],"there's":["there","is"],"theres":["there","is"],"here's":["here","is"],"heres":["here","is"],
 "what's":["what","is"],"whats":["what","is"],"who's":["who","is"],"whos":["who","is"],"where's":["where","is"],"wheres":["where","is"],
 "when's":["when","is"],"whens":["when","is"],"how's":["how","is"],"hows":["how","is"],"i've":["i","have"],"ive":["i","have"],
 "you've":["you","have"],"youve":["you","have"],"we've":["we","have"],"weve":["we","have"],"they've":["they","have"],"theyve":["they","have"],
 "could've":["could","have"],"couldve":["could","have"],"should've":["should","have"],"shouldve":["should","have"],"would've":["would","have"],"wouldve":["would","have"],
 "i'll":["i","will"],"ill":["i","will"],"you'll":["you","will"],"youll":["you","will"],"he'll":["he","will"],"hell":["he","will"],
 "she'll":["she","will"],"shell":["she","will"],"we'll":["we","will"],"well":["we","will"],"they'll":["they","will"],"theyll":["they","will"],
 "can't":["can","not"],"cant":["can","not"],"won't":["will","not"],"wont":["will","not"],"don't":["do","not"],"dont":["do","not"],
 "doesn't":["does","not"],"doesnt":["does","not"],"didn't":["did","not"],"didnt":["did","not"],"isn't":["is","not"],"isnt":["is","not"],
 "aren't":["are","not"],"arent":["are","not"],"wasn't":["was","not"],"wasnt":["was","not"],"weren't":["were","not"],"werent":["were","not"],
 "haven't":["have","not"],"havent":["have","not"],"hasn't":["has","not"],"hasnt":["has","not"],"hadn't":["had","not"],"hadnt":["had","not"],
 "shouldn't":["should","not"],"shouldnt":["should","not"],"couldn't":["could","not"],"couldnt":["could","not"],"wouldn't":["would","not"],"wouldnt":["would","not"],
 "mustn't":["must","not"],"mustnt":["must","not"],"needn't":["need","not"],"neednt":["need","not"],"let's":["let","us"],"lets":["let","us"]
};
const CONTRACTION_SUFFIX={
 "can't":"n't","cant":"n't","won't":"n't","wont":"n't","don't":"n't","dont":"n't",
 "doesn't":"n't","doesnt":"n't","didn't":"n't","didnt":"n't","isn't":"n't","isnt":"n't",
 "aren't":"n't","arent":"n't","wasn't":"n't","wasnt":"n't","weren't":"n't","werent":"n't",
 "haven't":"n't","havent":"n't","hasn't":"n't","hasnt":"n't","hadn't":"n't","hadnt":"n't",
 "shouldn't":"n't","shouldnt":"n't","couldn't":"n't","couldnt":"n't","wouldn't":"n't","wouldnt":"n't",
 "mustn't":"n't","mustnt":"n't","needn't":"n't","neednt":"n't"
};
function lexicalTokens(value){
 const source=String(value||'').normalize('NFKC'),regex=/[A-Za-z0-9]+(?:['’\x60][A-Za-z0-9]+)*/g;
 const result=[];let match;
 while((match=regex.exec(source)))result.push({text:match[0],normalized:match[0].toLowerCase().replace(/[’\x60]/g,"'"),start:match.index,end:match.index+match[0].length});
 return result;
}
function normalizeWord(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[’\x60]/g,"'");}
function expandTokens(value){
 const originals=lexicalTokens(value),units=[];
 originals.forEach((token,tokenIndex)=>{
  const variants=C[token.normalized]||[token.normalized];
  variants.forEach((canonical,partIndex)=>{
   const contracted=variants.length>1;let suffix='';
   if(contracted&&partIndex>0){
    const raw=token.text.replace(/[’\x60]/g,"'"),prefix=variants[0];
    suffix=CONTRACTION_SUFFIX[token.normalized] || (raw.replace(/'/g,'').toLowerCase().indexOf(prefix)===0?raw.slice(prefix.length):("'"+canonical));
    if(!suffix)suffix="'"+canonical.slice(0,1);
   }
   units.push({canonical,original:token,tokenIndex,partIndex,partCount:variants.length,suffix,contracted});
  });
 });
 return {originals,units};
}
function levenshtein(a,b){
 const rows=a.length+1,cols=b.length+1,dp=Array.from({length:rows},()=>new Array(cols).fill(0));
 for(let i=0;i<rows;i++)dp[i][0]=i;for(let j=0;j<cols;j++)dp[0][j]=j;
 for(let i=1;i<rows;i++)for(let j=1;j<cols;j++)dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
 let i=a.length,j=b.length,expected=[],typed=[];
 while(i>0||j>0){
  if(i>0&&j>0&&dp[i][j]===dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1)){
   const same=a[i-1]===b[j-1];expected.push({type:same?'same':'missing',text:a[i-1]});typed.push({type:same?'same':'extra',text:b[j-1]});i--;j--;continue;
  }
  if(i>0&&dp[i][j]===dp[i-1][j]+1){expected.push({type:'missing',text:a[i-1]});i--;continue;}
  if(j>0){typed.push({type:'extra',text:b[j-1]});j--;}
 }
 return {expected:expected.reverse(),typed:typed.reverse(),distance:dp[a.length][b.length]};
}
function likelyTypo(a,b){
 if(!a||!b||a===b||a.length<=4||b.length<=4)return false;
 const d=levenshtein(a,b).distance;
 return d<=2&&d/Math.max(a.length,b.length)<=0.25;
}
function sentenceRanges(text){
 const source=String(text||''),ranges=[];let start=0;
 for(let i=0;i<source.length;i++){
  if(/[.!?;\n]/.test(source[i])){
   let end=i+1;while(end<source.length&&/["'”’)\]]/.test(source[end]))end++;
   if(source.slice(start,end).trim())ranges.push({start:start,end:end,text:source.slice(start,end).trim()});
   start=end;while(start<source.length&&/\s/.test(source[start]))start++;i=start-1;
  }
 }
 if(source.slice(start).trim())ranges.push({start:start,end:source.length,text:source.slice(start).trim()});
 if(!ranges.length&&source.trim())ranges.push({start:0,end:source.length,text:source.trim()});
 return ranges;
}
function contextFor(source,token){
 const ranges=sentenceRanges(source),sentenceIndex=ranges.findIndex(r=>token&&token.start>=r.start&&token.start<r.end);
 const index=sentenceIndex>=0?sentenceIndex:0,sentence=ranges[index]||{start:0,end:String(source||'').length,text:String(source||'')};
 const words=lexicalTokens(String(source||'').slice(sentence.start,sentence.end));
 const local=words.findIndex(w=>token&&w.start+sentence.start===token.start),position=local>=0?local:0;
 return {sentenceNumber:index+1,sentenceText:sentence.text,wordPosition:position+1,before:words.slice(Math.max(0,position-3),position).map(x=>x.text),after:words.slice(position+1,position+4).map(x=>x.text)};
}
function operation(kind,eu,tu,expectedIndex,typedIndex,expectedText,typedText,previousTypedIndex){
 const expected=eu?eu.original:null,actual=tu?tu.original:null,suffix=kind==='missing'&&eu&&eu.contracted&&eu.partIndex>0;
 const expectedContext=expected?contextFor(expectedText,expected):null,typedContext=actual?contextFor(typedText,actual):null;
 const typedOriginals=lexicalTokens(typedText);
 const matchedPrefix=suffix&&Number.isInteger(previousTypedIndex)&&previousTypedIndex>=0&&typedOriginals[previousTypedIndex]?typedOriginals[previousTypedIndex].text:null;
 return {
  kind:suffix?'missing-suffix':kind,expected:expected?expected.text:null,actual:actual?actual.text:null,matchedPrefix:matchedPrefix,expectedWord:expected?expected.text:null,
  expectedPart:eu?eu.canonical:null,displayExpected:suffix?(eu.suffix||("'"+eu.canonical)):expected?expected.text:null,
  expectedIndex:expectedIndex===null?null:expectedIndex,typedIndex:typedIndex===null?null:typedIndex,
  expectedStart:expected?expected.start:null,expectedEnd:expected?expected.end:null,typedStart:actual?actual.start:null,typedEnd:actual?actual.end:null,
  characterDiff:expected&&actual&&kind!=='correct'?levenshtein(expected.text,actual.text):null,
  expectedContext:expectedContext,typedContext:typedContext,context:expectedContext||typedContext
 };
}
function compare(expectedText,typedText){
 const expectedSource=String(expectedText||''),typedSource=String(typedText||''),a=expandTokens(expectedSource).units,b=expandTokens(typedSource).units;
 const rows=a.length+1,cols=b.length+1,dp=Array.from({length:rows},()=>new Array(cols).fill(0)),back=Array.from({length:rows},()=>new Array(cols));
 for(let i=1;i<rows;i++){dp[i][0]=i;back[i][0]='missing';}
 for(let j=1;j<cols;j++){dp[0][j]=j;back[0][j]='extra';}
 for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){
  const same=a[i-1].canonical===b[j-1].canonical,spelling=!same&&likelyTypo(a[i-1].canonical,b[j-1].canonical),sub=same?0:(spelling?0.42:1.25);
  const options=[
   {cost:dp[i-1][j]+1,op:'missing',rank:1},
   {cost:dp[i][j-1]+1,op:'extra',rank:2},
   {cost:dp[i-1][j-1]+sub,op:same?'correct':(spelling?'spelling':'wrong'),rank:0}
  ].sort((x,y)=>x.cost-y.cost||x.rank-y.rank);
  dp[i][j]=options[0].cost;back[i][j]=options[0].op;
 }
 let i=a.length,j=b.length,operations=[];
 while(i>0||j>0){
  const op=back[i][j];
  if(i>0&&j>0&&(op==='correct'||op==='spelling'||op==='wrong')){operations.push(operation(op,a[i-1],b[j-1],a[i-1].tokenIndex,b[j-1].tokenIndex,expectedSource,typedSource));i--;j--;continue;}
  if(i>0&&op==='missing'){operations.push(operation('missing',a[i-1],null,a[i-1].tokenIndex,null,expectedSource,typedSource,j>0?b[j-1].tokenIndex:null));i--;continue;}
  if(j>0){operations.push(operation('extra',null,b[j-1],null,b[j-1].tokenIndex,expectedSource,typedSource));j--;continue;}
  if(i>0){operations.push(operation('missing',a[i-1],null,a[i-1].tokenIndex,null,expectedSource,typedSource));i--;}
 }
 operations.reverse();
 const counts={correct:0,spelling:0,wrong:0,missing:0,missingSuffix:0,extra:0,expectedWords:a.length,typedWords:b.length};
 operations.forEach(op=>{if(op.kind==='missing-suffix')counts.missingSuffix++;else if(Object.prototype.hasOwnProperty.call(counts,op.kind))counts[op.kind]++;});
 const earned=Math.max(0,counts.correct+counts.spelling*0.5-counts.extra*0.5);
 const score=a.length?Math.max(0,Math.min(100,Math.round(earned/a.length*100))):(b.length?0:100);
 return {expectedText:expectedSource,typedText:typedSource,operations,counts,score,perfect:operations.every(op=>op.kind==='correct'),expectedTokenCount:expandTokens(expectedSource).originals.length,typedTokenCount:expandTokens(typedSource).originals.length};
}
root.AyshanDictationCore={compare:compare,normalizeWord:normalizeWord,tokenize:function(value){return expandTokens(value).units;}};
})(window);
