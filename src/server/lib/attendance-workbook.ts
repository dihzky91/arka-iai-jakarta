import JSZip from "jszip";
import type { ReportTable } from "@/lib/attendance-report";

const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const mime="application/vnd.openxmlformats-officedocument.spreadsheetml.";
function xml(value:string) {
  // XML mengizinkan tab, LF, dan CR di antara karakter kontrol C0.
  return value.slice(0,32760).replace(/[^\t\n\r\u0020-\ufffd]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
}
function column(n:number):string {
  return (n>26?column(Math.floor((n-1)/26)):"")+String.fromCharCode(65+(n-1)%26);
}
function relations(items:string[]) {
  return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+items.join("")+"</Relationships>";
}
function link(id:number,kind:string,target:string) {
  return `<Relationship Id="rId${id}" Type="${rel}/${kind}" Target="${xml(target)}"${kind==="hyperlink"?' TargetMode="External"':""}/>`;
}
const styles=`<styleSheet xmlns="${ns}">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font><font><u/><color rgb="FF1851AD"/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF153458"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF126C78"/></patternFill></fill></fills>
<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">${[[0,0],[1,2],[1,3],[2,0]].map(([font,fill])=>`<xf xfId="0" numFmtId="0" fontId="${font}" fillId="${fill}" borderId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`).join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export async function workbook(tables:Record<string,ReportTable>,period:string) {
  const zip=new JSZip();
  const names=Object.keys(tables);
  const paths=names.map((_,i)=>"worksheets/sheet"+(i+1)+".xml");
  const types=(path:string,kind:string)=>`<Override PartName="/xl/${path}" ContentType="${mime}${kind}+xml"/>`;
  zip.file("[Content_Types].xml",`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types("workbook.xml","sheet.main")}${types("styles.xml","styles")}${paths.map(p=>types(p,"worksheet")).join("")}</Types>`);
  zip.file("_rels/.rels",relations([link(1,"officeDocument","xl/workbook.xml")]));
  zip.file("xl/styles.xml",styles);
  zip.file("xl/_rels/workbook.xml.rels",relations([...paths.map((p,i)=>link(i+1,"worksheet",p)),link(names.length+1,"styles","styles.xml")]));
  zip.file("xl/workbook.xml",`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${names.map((name,i)=>`<sheet name="${xml(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`);
  names.forEach((name,i)=>{
    const {columns,rows}=tables[name]!;
    const end=column(columns.length);
    const frozen=columns[1]==="Tanggal kerja"?2:1;
    const widths=columns.map((label,j)=>Math.min(52,Math.max(j===0?24:14,label.length+5,...rows.slice(0,500).map(r=>String(r[j]??"").startsWith("https://")?16:String(r[j]??"").length+3))));
    const cols=widths.map((w,j)=>`<col min="${j+1}" max="${j+1}" width="${w}" customWidth="1"/>`).join("");
    const hrefs:string[]=[],links:string[]=[];
    // Explicit inline strings keep user input literal even when it starts with "=".
    const data=[["IAI Wilayah DKI Jakarta  •  ARKA  /  "+name+"  /  "+period],columns,...rows].map((row,k)=>{
      const cells=row.map((v,j)=>{
        const ref=column(j+1)+(k+1);
        const map=columns[j]?.startsWith("Peta") && typeof v==="string" && v.startsWith("https://www.google.com/maps/search/?api=1&query=");
        if(map){
          hrefs.push(link(hrefs.length+1,"hyperlink",String(v)));
          links.push(`<hyperlink ref="${ref}" r:id="rId${hrefs.length}"/>`);
        }
        return typeof v==="number" && Number.isFinite(v)?`<c r="${ref}"><v>${v}</v></c>`:
          `<c r="${ref}" t="inlineStr" s="${map?3:k===0?1:k===1?2:0}"><is><t xml:space="preserve">${map?"Lihat lokasi":xml(String(v))}</t></is></c>`;
      }).join("");
      return `<row r="${k+1}"${k<2?' ht="34" customHeight="1"':""}>${cells}</row>`;
    }).join("");
    const pane=column(frozen+1)+"3";
    zip.file("xl/"+paths[i],`<worksheet xmlns="${ns}" xmlns:r="${rel}"><sheetViews><sheetView workbookViewId="0"><pane xSplit="${frozen}" ySplit="2" topLeftCell="${pane}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${data}</sheetData><autoFilter ref="A2:${end}${rows.length+2}"/><mergeCells count="1"><mergeCell ref="A1:${end}1"/></mergeCells>${links.length?"<hyperlinks>"+links.join("")+"</hyperlinks>":""}</worksheet>`);
    if(hrefs.length)zip.file("xl/worksheets/_rels/sheet"+(i+1)+".xml.rels",relations(hrefs));
  });
  return zip.generateAsync({type:"base64",compression:"DEFLATE"});
}
