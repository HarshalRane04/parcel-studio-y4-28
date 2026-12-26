const designFinishes={
  low:{accent:'#21665a',roof:'#79ad97',wall:'#316e60',trim:'#245346',glass:'#3b7568',line:'#a7c4b4',section:'#417b70'},
  step:{accent:'#946438',roof:'#c9a57f',wall:'#946438',trim:'#76532f',glass:'#a77f55',line:'#dfc7aa',section:'#946438'},
  court:{accent:'#436b88',roof:'#97b2bf',wall:'#436b88',trim:'#33566c',glass:'#63869c',line:'#bed0d7',section:'#436b88'},
  pavilion:{accent:'#736080',roof:'#b8a6bd',wall:'#736080',trim:'#61506c',glass:'#907b99',line:'#d8cbd9',section:'#736080'},
  'local-court':{accent:'#647337',roof:'#929f63',wall:'#63743d',trim:'#465327',glass:'#859450',line:'#d7dfb2',section:'#657738'},
  'local-bar':{accent:'#923e58',roof:'#c894a2',wall:'#934d64',trim:'#6e3748',glass:'#a7657c',line:'#e2bbca',section:'#924c63'}
};
export const finishFor=id=>designFinishes[id]||designFinishes.low;
export const designAccent=id=>finishFor(id).accent;
