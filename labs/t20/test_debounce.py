import subprocess
MS = 1_000_000
def trace(events, end):
    return ''.join(f'{i},{t*MS},{v}\n' for i,(t,v) in enumerate(events,1)) + f'end,{end*MS}\n'
def run(data):
    return subprocess.run(['./debounce'], input=data, text=True, capture_output=True, timeout=5)
edges=[]; expected=[]
for i in range(100):
    t=100+i*150
    edges.extend([(t,1),(t+3,0),(t+7,1),(t+60,0),(t+64,1),(t+68,0)])
    expected += [f'press,{(t+27)*MS}', f'release,{(t+88)*MS}']
r=run(trace(edges,15100))
assert r.returncode==0 and r.stdout.splitlines()==expected and r.stderr.strip()=='press=100 release=100'
r=run(trace([(0,1),(19,0)],50))
assert r.returncode==0 and not r.stdout
r=run(trace([(0,1),(20,0),(40,1),(60,0)],80))
assert r.returncode==0 and r.stdout.splitlines()==[f'{s},{t*MS}' for s,t in [('press',20),('release',40),('press',60),('release',80)]]
for bad in ['1,0,1\n3,30000000,0\nend,60000000\n','1,10,1\n2,9,0\nend,20\n',
            '1,0,1\n', 'end,0\n1,1,1\n', '1,0,0\nend,0\n','1,0,1\x00x\nend,0\n']:
    r=run(bad)
    assert r.returncode==1 and not r.stdout
print('PASS: 100 bounce clusters, exact boundary, short pulse, six invalid traces')
