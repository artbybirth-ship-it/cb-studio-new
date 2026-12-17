import json,uuid,copy,sys,math
S='/PATH/TO/SCRATCH/'; f=S+'data/store.json'; s=json.load(open(f))
s['projects']=[p for p in s['projects'] if not p['title'].startswith('ZZ Eraser')]
base=next(p for p in s['projects'] if p['scenes'] and not p['title'].startswith('ZZ Eraser')); p=copy.deepcopy(base); p['id']=str(uuid.uuid4()); p['title']='ZZ Eraser test'
c=lambda x,y:dict(x=x,y=y,inX=x,inY=y,outX=x,outY=y)
rect=lambda w,h:dict(closed=True,anchors=[c(-w/2,-h/2),c(w/2,-h/2),c(w/2,h/2),c(-w/2,h/2)])
def oval(r):
    k=r*.5523
    return dict(closed=True,anchors=[dict(x=r,y=0,inX=r,inY=-k,outX=r,outY=k),dict(x=0,y=r,inX=k,inY=r,outX=-k,outY=r),dict(x=-r,y=0,inX=-r,inY=k,outX=-r,outY=-k),dict(x=0,y=-r,inX=-k,inY=-r,outX=k,outY=-r)])
line=lambda w:dict(closed=False,anchors=[c(-w/2,0),c(w/2,0)])
def d(id,x,y,paths,**k): return {**dict(id=id,type='drawing',name=id,x=x,y=y,scale=1,rotation=0,opacity=1,startTime=0,paths=paths,strokeColor='#111111',strokeWidth=8),**k}
objs=[d('both',350,300,[rect(400,300)],fillColor='#ff5533'),
 d('fillonly',960,300,[oval(150)],fillColor='#33aa55',strokeColor='none'),
 d('turned',1550,300,[rect(300,200)],fillColor='#3377ff',rotation=30,stretchX=1.4),
 d('thick',350,700,[line(500)],strokeWidth=30,strokeColor='#222222'),
 d('taper',960,700,[line(500)],strokeWidth=40,strokeProfile='taperBoth',strokeColor='#8822aa'),
 d('arrow',1550,700,[line(500)],strokeWidth=8,arrowEnd='triangle',strokeColor='#aa2222'),
 d('locked',350,950,[rect(400,120)],fillColor='#999999',locked=True),
 d('hidden',960,950,[rect(400,120)],fillColor='#bbbb22',hidden=True),
 d('under',1550,950,[rect(400,160)],fillColor='#ffcc00'), d('over',1600,950,[oval(60)],fillColor='#00aacc')]
sc=p['scenes'][0]; sc['id']=str(uuid.uuid4()); sc['project']=p['id']; sc['editor_data']={**sc['editor_data'],'objects':objs,'background':'#ffffff'}; sc['editor_data'].pop('library',None)
p['scenes']=[sc]; s['projects'].insert(0,p)
q=copy.deepcopy(next(x for x in s['projects'] if not x['title'].startswith('ZZ Eraser') and any(o['type']=='character' and 'Sardar' in o['name'] for sc in x['scenes'] for o in sc['editor_data'].get('objects',[])))); q['id']=str(uuid.uuid4()); q['title']='ZZ Eraser pose'; q['width']=1920; q['height']=1080
for sc in q['scenes']: sc['id']=str(uuid.uuid4()); sc['project']=q['id']
# one character, where the pose test presses: small and turned, so the Eraser works through its turn and size
for sc in q['scenes']:
    one=[o for o in sc['editor_data']['objects'] if o['type']=='character'][:1]
    for o in one: o.update(x=1500,y=760,scale=0.5,rotation=20)
    sc['editor_data']['objects']=one
s['projects'].insert(0,q)
json.dump(s,open(f,'w')); json.dump([p['id'],q['id']],open(S+'ids.json','w')); print(p['id'],q['id'],[(o['name'],o['x'],o['y'],o.get('scale'),o.get('rotation')) for sc in q['scenes'] for o in sc['editor_data']['objects']])
