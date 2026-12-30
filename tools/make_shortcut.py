"""공유용 단축어 파일을 만듭니다. 토큰과 표 링크는 파일에 들어가지 않고, 추가할 때 단축어 앱이 물어봅니다.

사용법: python3 tools/make_shortcut.py
만든 뒤 Mac에서 서명해야 다른 사람이 열 수 있습니다 (README 참고).
"""
import plistlib,uuid,json,re
U=lambda:str(uuid.uuid4()).upper();O="\ufffc"
def tok(s,*v):
    pos=[i for i,c in enumerate(s) if c==O];assert len(pos)==len(v)
    return {"Value":{"string":s,"attachmentsByRange":{"{%d, 1}"%len(s[:p].encode("utf-16-le")[::2]):x for p,x in zip(pos,v)}},"WFSerializationType":"WFTextTokenString"}
out=lambda u,n:{"OutputUUID":u,"Type":"ActionOutput","OutputName":n}
inp={"Type":"ExtensionInput"}
A=[]
def act(i,name,**p):
    u=U();A.append({"WFWorkflowActionIdentifier":"is.workflow.actions."+i,"WFWorkflowActionParameters":{"UUID":u,"CustomOutputName":name,**p}});return out(u,name)
rep=lambda name,src,f,r:act("text.replace",name,WFInput=tok(O,src),WFReplaceTextFind=f,WFReplaceTextReplace=r,WFReplaceTextRegularExpression=True,WFReplaceTextCaseSensitive=True)
FIND=[r'[\n\r\t"\\]+',r'^\s*([^|]*?)\s*\|[\s\S]*$',r'^[^|]*\|\s*']
T=act("gettext","노션 토큰",WFTextActionText="")
L=act("gettext","가계부 링크",WFTextActionText="")
DB=rep("표 번호",L,r"^[\s\S]*?([0-9a-f]{32})[\s\S]*$","$1")
c=rep("정리한 내용",inp,FIND[0]," | ")
card=rep("카드 이름",c,FIND[1],"$1")
body=rep("알림 본문",c,FIND[2],"")
TPL='{"parent":{"database_id":"'+O+'"},"properties":{"앱":{"title":[{"text":{"content":"'+O+'"}}]},"알림 원문":{"rich_text":[{"text":{"content":"'+O+'"}}]}}}'
j=act("gettext","보낼 내용",WFTextActionText=tok(TPL,DB,card,body))
H=lambda k,v:{"WFItemType":0,"WFKey":tok(k),"WFValue":v}
act("downloadurl","노션 응답",WFURL="https://api.notion.com/v1/pages",Advanced=True,ShowHeaders=True,WFHTTPMethod="POST",WFHTTPBodyType="File",WFRequestVariable={"Value":j,"WFSerializationType":"WFTextTokenAttachment"},
 WFHTTPHeaders={"Value":{"WFDictionaryFieldValueItems":[H("Authorization",tok("Bearer "+O,T)),H("Notion-Version",tok("2022-06-28")),H("Content-Type",tok("application/json"))]},"WFSerializationType":"WFDictionaryFieldValue"})
W={"WFWorkflowMinimumClientVersion":900,"WFWorkflowMinimumClientVersionString":"900","WFWorkflowClientVersion":"2302.0.4","WFWorkflowIcon":{"WFWorkflowIconStartColor":4292093695,"WFWorkflowIconGlyphNumber":59511},
"WFWorkflowActions":A,"WFWorkflowInputContentItemClasses":["WFStringContentItem"],"WFWorkflowOutputContentItemClasses":[],"WFWorkflowTypes":[],"WFWorkflowHasShortcutInputVariables":True,"WFWorkflowHasOutputFallback":False,
"WFWorkflowImportQuestions":[{"Category":"Parameter","ActionIndex":0,"ParameterKey":"WFTextActionText","Text":"노션에서 복사한 토큰을 붙여넣으세요. (ntn_ 으로 시작해요)","DefaultValue":""},{"Category":"Parameter","ActionIndex":1,"ParameterKey":"WFTextActionText","Text":"복사한 가계부 표의 링크를 붙여넣으세요.","DefaultValue":""}]}
plistlib.dump(W,open("ledger-share.shortcut","wb"),fmt=plistlib.FMT_BINARY)
# 확인: 같은 정규식으로 만든 JSON이 올바른지
for s in ['신한카드|[Web발신]\n신한카드(1234)승인 홍*동\n12,000원 일시불\n12/28 16:40\n스타벅스 "강남"','토스뱅크 | 스타벅스에서 5,600원 결제했어요']:
    x=re.sub(FIND[0]," | ",s);k=re.sub(FIND[1],r"\1",x);b=re.sub(FIND[2],"",x,count=1)
    k0=re.sub(r"^[\s\S]*?([0-9a-f]{32})[\s\S]*$",r"\1","https://app.notion.com/p/me/Ledger-0123456789abcdef0123456789abcdef?v=abc&pvs=4");assert k0=="0123456789abcdef0123456789abcdef";d=json.loads(TPL.replace(O,k0,1).replace(O,k,1).replace(O,b,1));print(d["properties"]["앱"]["title"][0]["text"]["content"],"=>",d["properties"]["알림 원문"]["rich_text"][0]["text"]["content"])
P=plistlib.load(open("ledger-share.shortcut","rb"))
for a in P["WFWorkflowActions"]:
    v=a["WFWorkflowActionParameters"].get("WFTextActionText")
    if isinstance(v,dict):
        for r in v["Value"]["attachmentsByRange"]:
            i=int(re.search(r"\d+",r)[0]);assert v["Value"]["string"].encode("utf-16-le")[2*i:2*i+2].decode("utf-16-le")==O
print(len(P["WFWorkflowActions"]),"actions ok")
# 노션 없이 쓰는 단축어의 바탕. 알림 자동화와 '앱|제목|본문' 변수는 아이폰에서 넣고 iCloud 링크로 공유한다 (CLAUDE.md 참고)
A.clear()
to=act("gettext","알림 보낼 주소",WFTextActionText="")
say=act("gettext","받은 알림",WFTextActionText="||")
act("downloadurl","가계부 응답",WFURL=tok(O,to),Advanced=True,ShowHeaders=False,WFHTTPMethod="POST",WFHTTPBodyType="File",WFRequestVariable={"Value":say,"WFSerializationType":"WFTextTokenAttachment"})
W["WFWorkflowImportQuestions"]=[{"Category":"Parameter","ActionIndex":0,"ParameterKey":"WFTextActionText","Text":"가계부 앱에서 복사한 주소를 붙여넣으세요. (https:// 로 시작해요)","DefaultValue":""}]
plistlib.dump(W,open("ledger-box.shortcut","wb"),fmt=plistlib.FMT_BINARY)
Q=plistlib.load(open("ledger-box.shortcut","rb"));assert len(Q["WFWorkflowActions"])==3 and Q["WFWorkflowActions"][0]["WFWorkflowActionParameters"]["WFTextActionText"]=="";print("노션 없는 버전 ok")
