"""Build only the shipped RP2040 reference in an isolated directory, no flashing."""
import hashlib, json, os, shutil, struct, subprocess, tempfile, zipfile
from datetime import datetime, timezone
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
default_lab = ROOT / 'lab' / 'arm'
LAB = Path(os.environ.get('BP_ARM_LAB', default_lab))
SDK = LAB / 'pico-sdk-a1438dff1d38bd9c65dbd693f0e5db4b9ae91779'
GCC = LAB / 'xpack-arm-none-eabi-gcc-15.2.1-1.1'
CM = LAB / 'python' / 'cmake' / 'data' / 'bin'
NJ = LAB / 'python' / 'bin'
SRC = ROOT / 'fixtures' / 'pico'
OUT = ROOT / 'evidence' / 'pico'
resume = os.environ.get('BP_PICO_RESUME')
if resume and (Path(resume).name != resume or not resume.startswith('build-')):
    raise ValueError('Expected an isolated build directory name')
WORK = LAB / resume if resume else Path(tempfile.mkdtemp(prefix='build-', dir=LAB))
if resume and (WORK.resolve().parent != LAB.resolve() or not (WORK/'build/bp_probe.elf').is_file()):
    raise ValueError('Expected an existing isolated link result')
ENV = {k:v for k,v in os.environ.items() if k.upper() in {'WINDIR','SYSTEMROOT','PATHEXT','COMSPEC','PROGRAMFILES','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'}}
ENV.update(PATH=os.pathsep.join(str(p) for p in [CM,NJ,GCC/'bin',Path(os.environ['SystemRoot'])/'System32']),
           TEMP=str(WORK),TMP=str(WORK),PICO_SDK_PATH=str(SDK),SOURCE_DATE_EPOCH='1746144000')
log={'id':'P16','at':datetime.now(timezone.utc).isoformat(),'target':'pico','platform':'rp2040','bus':'I2C0',
     'sdk':SDK.name,'toolchain':GCC.name,'source':'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf#page=14',
     'allowed':['board_config.h'],'events':[],'pass':False,'flashed':False,'physical':'unchecked','production':False}
def run(*a):
    cmd=list(map(str,a))
    r=subprocess.run(cmd,cwd=WORK,env=ENV,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=140)
    msg=r.stdout+'\n'+r.stderr
    (WORK/(('resume-' if resume else '')+'command-%02d.log'%len(log['events']))).write_text(msg,encoding='utf-8')
    log['events'].append({'cmd':[s.replace(str(LAB),'<ARM>').replace(LAB.as_posix(),'<ARM>') for s in cmd],'status':r.returncode})
    if r.returncode:
        print(msg[-1300:])
        raise RuntimeError('Build failure, see '+str(WORK))
    return r.stdout
def sha(b):return hashlib.sha256(b).hexdigest()
def body(p):return p.read_bytes()
def save(p,d):p.write_bytes((json.dumps(d,ensure_ascii=False,indent=2)+'\n').encode('utf8'))
def inspect(phase):
    run(CM/'cmake.exe','--build','build','--target','bp_probe','-j','4')
    elf=WORK/'build'/'bp_probe.elf'
    binary=body(elf)
    assert binary[:6]==b'\x7fELF\x01\x01' and struct.unpack_from('<HH',binary,16)==(2,40)
    entry=struct.unpack_from('<I',binary,24)[0]
    assert 0x10000000<=entry<0x10200000
    detail=run(GCC/'bin'/'arm-none-eabi-readelf.exe','-h',elf)
    assert 'ARM' in detail and 'EXEC' in detail
    binfile=WORK/'build'/('probe-'+phase+'.bin')
    run(GCC/'bin'/'arm-none-eabi-objcopy.exe','-O','binary',elf,binfile)
    flash=body(binfile)
    assert 512<len(flash)<2000000
    initial,reset=struct.unpack_from('<II',flash,256)
    assert 0x20000000<=initial<=0x20042000 and reset%2==1
    assert 0x10000000<=reset<0x10000000+len(flash)
    log[phase]={'elf':sha(binary),'size':len(binary),'entry':hex(entry),'bin':sha(flash),'bytes':len(flash),'stack':hex(initial),'reset':hex(reset),'header':sha(body(WORK/'board_config.h')),'compiled':True}
    if phase=='patched':
        (OUT/'readelf.txt').write_bytes(detail.encode())
        (SRC/'bp_probe.elf').write_bytes(binary)
    print(phase,log[phase],flush=True)
try:
    print('Build directory',WORK,flush=True)
    OUT.mkdir(exist_ok=True,parents=True)
    orig=body(ROOT/'fixtures'/'board_config.h')
    corrected=body(SRC/'board_config.h')
    assert sha(orig)=='140f2f895677bb615f8c46858422cfc3c2b7d6388865918d73bacbcbbeeec53f'
    assert sha(corrected)=='04d99abf662aab061887bde916813eb50b9b2f3c99e49fffa6305920a329f6bd'
    assert orig.replace(b'SDA_PIN 9',b'SDA_PIN 8').replace(b'SCL_PIN 8',b'SCL_PIN 9')==corrected
    for name in ['main.c','CMakeLists.txt','NOTES.md']:
        if resume:assert body(SRC/name)==body(WORK/name)
        else:shutil.copyfile(SRC/name,WORK/name)
    if resume:assert body(WORK/'board_config.h')==orig
    else:(WORK/'board_config.h').write_bytes(orig)
    files=['main.c','CMakeLists.txt','NOTES.md','board_config.h']
    before={name:sha(body(WORK/name)) for name in files}
    log['tools']=[run(CM/'cmake.exe','--version').splitlines()[0],run(NJ/'ninja.exe','--version').strip(),run(GCC/'bin'/'arm-none-eabi-gcc.exe','--version').splitlines()[0]]
    links = ['-no-canonical-prefixes','-Wl,--strip-debug']
    run(CM/'cmake.exe','-G','Ninja','-S','.','-B','build','-DCMAKE_BUILD_TYPE=Release',
        '-DCMAKE_EXE_LINKER_FLAGS='+' '.join(links),'-DPICO_TOOLCHAIN_PATH='+GCC.as_posix(),'-DPICO_NO_PICOTOOL=1','-DPICO_PLATFORM=rp2040','-DPICO_BOARD=pico',
        '-DCMAKE_MAKE_PROGRAM='+(NJ/'ninja.exe').as_posix(),'-DPICO_SDK_FETCH_FROM_GIT=OFF','-DPICO_NO_FLASH=0')
    inspect('original')
    (WORK/'board_config.h').write_bytes(corrected)
    inspect('patched')
    after={name:sha(body(WORK/name)) for name in files}
    assert [k for k,v in before.items() if after[k]!=v]==['board_config.h']
    assert log['original']['bin']!=log['patched']['bin']
    log.update(before=before,after=after,originalMux={'SDA':9,'SCL':8,'valid':False},patchedMux={'SDA':8,'SCL':9,'valid':True})
    # Preserve the SDK notices with the reference build and the downloadable sources.
    shutil.copyfile(SDK/'LICENSE.TXT',SRC/'PICO_SDK_LICENSE.txt')
    shutil.copyfile(WORK/'board_config.h',SRC/'board_config.h')
    notices=['newlib-4.5.0/COPYING.NEWLIB','newlib-4.5.0/COPYING.LIBGLOSS','gcc-15.2.1/COPYING3','gcc-15.2.1/COPYING.RUNTIME']
    for name in notices:shutil.copyfile(GCC/'distro-info'/'licenses'/name,SRC/Path(name).name)
    a,b=[body(WORK/'build'/('probe-'+p+'.bin')) for p in ('original','patched')]
    changed=[[i,x,y] for i,(x,y) in enumerate(zip(a,b)) if x!=y]
    save(OUT/'binary-diff.json',{'changed':len(changed),'differences':changed,'lengths':[len(a),len(b)],'sha':[sha(t) for t in [a,b]]})
    log['pass']=True
    save(SRC/'build.json',{**log,'events':[], 'linkerFlags':links, 'distribution':'reference, debug info stripped at link time'})
finally:
    save(OUT/'run.json',log)
