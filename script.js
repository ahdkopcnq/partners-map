/* Carte publique decilo — synchronisation Google Sheets.
 * Types publics : Online & In-Store Partner + Production site uniquement pour decilo.
 * Le CSV actuellement publié contient aussi les partenaires online : ce filtrage
 * d'affichage n'est pas un contrôle d'accès au fichier source.
 * Pour une confidentialité réelle, remplacer CSV_URL par un export public limité.
 */
const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTj3dCbexK-9lDsQ0v7sVTCb86GTwO9Ee0oOxasYUfzwHNQhwvWxqxk1U-3l-h72Tj7v6-d8oWd7qHU/pub?gid=0&single=true&output=csv";
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const translations={
fr:{eyebrow:'Le réseau decilo',title:'Un partenaire près de chez vous.',intro:'Trouvez un centre partenaire et contactez-le pour prendre rendez-vous.',label:'Ville ou code postal',search:'Rechercher',geo:'Autour de moi',count:n=>`${n} centre${n>1?'s':''} partenaire${n>1?'s':''}`,reset:'Tout afficher',badge:'Partenaire en magasin',call:'Appeler',contact:'Contacter',directions:'Itinéraire',close:'Fermer',show:'Voir sur la carte',loading:'Chargement des partenaires…',error:'Les centres ne peuvent pas être chargés. Veuillez réessayer.',notFound:'Lieu introuvable. Précisez la ville et le pays.',geoError:'Votre position est indisponible. Recherchez une ville ou un code postal.',mapError:'La carte est indisponible. Les coordonnées des centres restent accessibles ci-dessous.',preview:'Aperçu • instantané du 1 décembre 2026',subject:'Demande de rendez-vous via decilo',body:'Bonjour,\n\nJ’ai trouvé vos coordonnées sur le site decilo et je souhaite prendre rendez-vous pour des protections auditives.\n\nPourriez-vous m’indiquer vos disponibilités ?\n\nMerci et à bientôt.',distance:'Distance à vol d’oiseau',empty:'Aucun centre disponible.'},
en:{eyebrow:'The decilo network',title:'A partner near you.',intro:'Find a partner centre and contact them to book an appointment.',label:'City or postal code',search:'Search',geo:'Near me',count:n=>`${n} partner centre${n===1?'':'s'}`,reset:'Show all',badge:'In-store partner',call:'Call',contact:'Contact',directions:'Directions',close:'Close',show:'View on map',loading:'Loading partners…',error:'Unable to load centres. Please try again.',notFound:'Location not found. Please specify the city and country.',geoError:'Your location is unavailable. Search for a city or postal code.',mapError:'The map is unavailable. Centre contact details remain accessible below.',preview:'Preview • snapshot from 1 December 2026',subject:'Appointment request via decilo',body:'Hello,\n\nI found your contact details on the decilo website and would like to book an appointment for hearing protection.\n\nCould you please let me know your availability?\n\nThank you and kind regards.',distance:'Straight-line distance',empty:'No centres available.'},
nl:{eyebrow:'Het decilo-netwerk',title:'Een partner bij u in de buurt.',intro:'Vind een partnercentrum en neem contact op om een afspraak te maken.',label:'Stad of postcode',search:'Zoeken',geo:'In mijn buurt',count:n=>`${n} partnercentr${n===1?'um':'a'}`,reset:'Alles tonen',badge:'Partner met winkel',call:'Bellen',contact:'Contact',directions:'Route',close:'Sluiten',show:'Bekijk op de kaart',loading:'Partners laden…',error:'De centra kunnen niet worden geladen. Probeer het opnieuw.',notFound:'Locatie niet gevonden. Vermeld de stad en het land.',geoError:'Uw locatie is niet beschikbaar. Zoek op stad of postcode.',mapError:'De kaart is niet beschikbaar. De contactgegevens van de centra blijven hieronder toegankelijk.',preview:'Voorbeeld • momentopname van 1 december 2026',subject:'Afspraakaanvraag via decilo',body:'Beste,\n\nIk heb uw contactgegevens gevonden op de website van decilo en wil graag een afspraak maken voor gehoorbescherming.\n\nKunt u mij uw beschikbaarheid laten weten?\n\nAlvast bedankt.\nMet vriendelijke groeten.',distance:'Afstand in vogelvlucht',empty:'Geen centra beschikbaar.'}
};
const requested=(new URLSearchParams(location.search).get('lang')||navigator.language||'en').toLowerCase().split(/[-_]/)[0];
const lang=translations[requested]?requested:'en',t=translations[lang],$=id=>document.getElementById(id);
document.documentElement.lang=lang;
document.title=t.eyebrow+' — decilo';

// Navigate the parent Odoo page, never GitHub or the inside of the iframe.
const partnerHelp={
 en:{text:'No partner nearby?',link:'Contact us.'},
 fr:{text:'Pas de partenaire à proximité ?',link:'Contactez-nous.'},
 nl:{text:'Geen partner in de buurt?',link:'Neem contact op.'}
};
$('partner-help-text').textContent=partnerHelp[lang].text;
$('partner-help-link').textContent=partnerHelp[lang].link;
// Fixed Odoo destination with the currently displayed language.
$('partner-help-link').href='https://decilo.odoo.com/'+lang+'/contact';
function fitContactHelp(){
 const paragraph=document.querySelector('.partner-introduction');
 const introduction=$('intro');
 const introHeight=introduction.getBoundingClientRect().height;
 const extra=Math.max(0,Math.ceil(paragraph.getBoundingClientRect().height-introHeight));
 document.querySelector('.locator').style.setProperty('--contact-extra-height',extra+'px');
}
fitContactHelp();
window.addEventListener('resize',fitContactHelp,{passive:true});
document.fonts?.ready.then(fitContactHelp);

for(const [id,key] of Object.entries({eyebrow:'eyebrow',title:'title',intro:'intro',searchLabel:'label',searchBtn:'search',geoBtn:'geo',resetBtn:'reset'})) $(id).textContent=t[key];
$('searchInput').placeholder=t.label;$('clearBtn').setAttribute('aria-label',t.reset);
document.querySelector(`nav a[href="?lang=${lang}"]`).setAttribute('aria-current','page');
let explicitSearchQuery=null,suppressAutocompleteUntil=0;
let autocomplete,isSearchMode=false,lastSelectedAt=0,pendingSearchTimer,geocodeTimer;
let map,geocoder,popup,partners=[],markers=[],visible=[],searchRequest=0,searchOrigin=null,loadingData=false,hasLoaded=false,lastSuccessfulLoad=0;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function isProductionSite(p){return p['Partner type']==='Production site' && p.Partner.toLowerCase()==='decilo';}
function validPartner(p){return (p['Partner type']==='Online & In-Store Partner' || isProductionSite(p)) && Boolean(p.Partner) && p.Latitude!=='' && p.Longitude!=='' && Number.isFinite(Number(p.Latitude)) && Number.isFinite(Number(p.Longitude)) && Math.abs(Number(p.Latitude))<=90 && Math.abs(Number(p.Longitude))<=180;}
function parsePartners(csv){
  if(!window.Papa) throw new Error('CSV parser unavailable');
  const result=Papa.parse(csv,{header:true,skipEmptyLines:'greedy',transformHeader:h=>h.replace(/^\uFEFF/,'').trim()});
  const fields=result.meta.fields||[];
  if(!['Partner','Partner type','Latitude','Longitude'].every(k=>fields.includes(k))) throw new Error('Unexpected CSV columns');
  if(result.errors.some(e=>['MissingQuotes','TooFewFields','TooManyFields'].includes(e.code))) throw new Error('Malformed CSV');
  // Retenir uniquement les champs utilisés par la carte, jamais les notes internes.
  return result.data.map(row=>Object.fromEntries(['Partner','Partner type','Address','Phone','Mail','Latitude','Longitude'].map(k=>[k,String(row[k]??'').trim()]))).map(p=>({...p,Latitude:p.Latitude.replace(',','.'),Longitude:p.Longitude.replace(',','.')})).filter(validPartner);
}
const svg={call:'<path d="M4 3h4l2 5-3 2c2 4 3 5 7 7l2-3 5 2v4c-9 2-19-8-17-17Z"/>',contact:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',directions:'<path d="m21 3-7 18-3-8-8-3 18-7Z"/>'};
function actions(p){const a=[];const phone=String(p.Phone||'').replace(/[^+\d]/g,'');const email=String(p.Mail||'').trim();if(phone)a.push(['call','tel:'+phone]);if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))a.push(['contact',`mailto:${email}?subject=${encodeURIComponent(t.subject)}&body=${encodeURIComponent(t.body)}`]);a.push(['directions',`https://www.google.com/maps/dir/?api=1&destination=${Number(p.Latitude)},${Number(p.Longitude)}`]);return '<div class="card-actions">'+a.map(([key,url])=>`<a ${key!=='directions'?'class="primary"':''} href="${esc(url)}" ${key==='directions'?'target="_blank" rel="noopener noreferrer"':''}><svg viewBox="0 0 24 24" aria-hidden="true">${svg[key]}</svg>${t[key]}</a>`).join('')+'</div>';}
function cardBody(p){return `${p.distance!==undefined?`<span class="distance" title="${esc(t.distance)}">${new Intl.NumberFormat(lang,{maximumFractionDigits:1}).format(p.distance)} km</span>`:''}<h2>${esc(p.Partner)}</h2><p class="address">${esc(p.Address)}</p>${actions(p)}`;}
// Keep every marker on the map; only the list follows the visible bounds.
let markerData=[];
const zoneEmpty={fr:'Aucun centre dans cette zone. Dézoomez pour voir plus de partenaires.',en:'No centres in this area. Zoom out to see more partners.',nl:'Geen centra in dit gebied. Zoom uit om meer partners te zien.'};
function deciloPin(){
 const image='<svg xmlns="http://www.w3.org/2000/svg" width="30" height="42" viewBox="0 0 30 42"><path d="M15 40C12 35 1 22 1 15a14 14 0 0 1 28 0c0 7-11 20-14 25Z" fill="#b98a2d" stroke="#fff" stroke-width="2"/><circle cx="15" cy="15" r="4" fill="#fff"/></svg>';
 return {url:'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(image),scaledSize:new google.maps.Size(30,42),anchor:new google.maps.Point(15,40)};
}
function updateVisibleList(){
 const bounds=map?.getBounds();
 const data=markerData.filter(p=>!bounds||bounds.contains({lat:Number(p.Latitude),lng:Number(p.Longitude)}));
 if(data.length===visible.length&&data.every((p,i)=>p===visible[i]))return;
 renderList(data);
}
function renderList(data){
 visible=data;$('list').replaceChildren();
 data.forEach(p=>{
  const index=markerData.indexOf(p);
  const card=document.createElement('article');card.className=isProductionSite(p)?'card card--decilo':'card';card.innerHTML=cardBody(p);
  if(map){const btn=document.createElement('button');btn.className='text-btn show-map';btn.textContent=t.show;btn.addEventListener('click',()=>{openPartner(index);if(matchMedia('(max-width:1000px)').matches)$('map').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'center'});});card.append(btn);}
  $('list').append(card);
 });
 if(!data.length&&markerData.length){const message=document.createElement('p');message.className='address';message.textContent=zoneEmpty[lang];$('list').append(message);}
 scheduleCardSizing();
}
function render(data,fit=true){
 markerData=data;markers.forEach(m=>m.setMap(null));markers=[];popup?.close();
 if(map)data.forEach((p,index)=>{
  const production=isProductionSite(p);
  const marker=new google.maps.Marker({map,position:{lat:Number(p.Latitude),lng:Number(p.Longitude)},title:p.Partner,...(production?{zIndex:google.maps.Marker.MAX_ZINDEX+1}:{}),icon:production?deciloPin():{path:google.maps.SymbolPath.CIRCLE,scale:7,fillColor:'#1d1d1f',fillOpacity:1,strokeColor:'#ffffff',strokeWeight:2}});
  marker.addListener('click',()=>openPartner(index));markers.push(marker);
 });
 renderList(data);
 if(map&&fit&&markers.length){const bounds=new google.maps.LatLngBounds();markers.forEach(m=>bounds.extend(m.getPosition()));map.fitBounds(bounds,55);google.maps.event.addListenerOnce(map,'idle',()=>{if(map.getZoom()>13)map.setZoom(13);});}
 else updateVisibleList();
}
function openPartner(i){
 const content=document.createElement('div');content.className=isProductionSite(markerData[i])?'popup popup--decilo':'popup';
 content.innerHTML=cardBody(markerData[i]);
 const close=document.createElement('button');close.type='button';close.className='popup-close';close.setAttribute('aria-label',t.close);close.textContent='×';close.addEventListener('click',()=>popup.close());content.append(close);
 content.addEventListener('keydown',e=>{if(e.key==='Escape'){popup.close();}});
 popup.close();const popupWidth=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--popup-width'))||280;popup.setOptions({minWidth:popupWidth+36,maxWidth:popupWidth+36});popup.setContent(content);popup.open({map,anchor:markers[i],shouldFocus:true});
}
function distance(a,b,c,d){const rad=x=>x*Math.PI/180;const z=Math.sin(rad(c-a)/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(rad(d-b)/2)**2;return 6371*2*Math.atan2(Math.sqrt(z),Math.sqrt(Math.max(0,1-z)));}
const allowedCountries=['AL','AD','AM','AT','AZ','BY','BE','BA','BG','HR','CY','CZ','DK','EE','FI','FR','GE','DE','GR','HU','IS','IE','IT','XK','LV','LI','LT','LU','MT','MD','MC','ME','NL','MK','NO','PL','PT','RO','RU','SM','RS','SK','SI','ES','SE','CH','TR','UA','GB','VA'];
const EUROPE_BOUNDS={north:72,south:34,east:45,west:-25};
const searchMessages={
 fr:{clear:'Effacer la recherche',outside:'Ce lieu se trouve en dehors de la zone couverte.',unavailable:'La recherche Google est indisponible. Vérifiez la connexion ou réessayez.',wait:'Chargement des centres, veuillez patienter.',searching:'Recherche en cours…'},
 en:{clear:'Clear search',outside:'This location is outside the covered area.',unavailable:'Google search is unavailable. Check your connection or try again.',wait:'Loading centres, please wait.',searching:'Searching…'},
 nl:{clear:'Zoekopdracht wissen',outside:'Deze locatie ligt buiten het gedekte gebied.',unavailable:'Google Zoeken is niet beschikbaar. Controleer uw verbinding of probeer het opnieuw.',wait:'De centra worden geladen. Even geduld.',searching:'Zoeken…'}
};
function countryAllowed(place){return (place.address_components||[]).some(c=>c.types.includes('country')&&allowedCountries.includes(c.short_name));}
function near(lat,lng,fit=true){
 searchOrigin={lat,lng};
 const sorted=partners.map(p=>({...p,distance:distance(lat,lng,Number(p.Latitude),Number(p.Longitude))})).sort((a,b)=>a.distance-b.distance);
 render(sorted,false);
 if(map&&fit){map.setCenter({lat,lng});map.setZoom(11);}
 $('status').textContent=partners.length?'':searchMessages[lang].wait;
}
function updateClearButton(){$('clearBtn').hidden=!$('searchInput').value.trim();}
function reset(){
 searchRequest++;clearTimeout(geocodeTimer);clearTimeout(pendingSearchTimer);isSearchMode=false;searchOrigin=null;
 $('searchInput').value='';updateClearButton();$('searchBtn').disabled=false;$('geoBtn').disabled=false;
 $('status').textContent=hasLoaded?(partners.length?'':t.empty):searchMessages[lang].wait;
 render(partners);$('list').scrollTop=0;
}
function usePlace(place){
 if(!place.geometry?.location)return false;
 if(!countryAllowed(place)){$('status').textContent=searchMessages[lang].outside;return true;}
 searchRequest++;clearTimeout(geocodeTimer);clearTimeout(pendingSearchTimer);$('searchBtn').disabled=false;
 lastSelectedAt=Date.now();isSearchMode=true;keepMobileSearchVisible();
 near(place.geometry.location.lat(),place.geometry.location.lng());$('list').scrollTop=0;updateClearButton();return true;
}
function initAutocomplete(){
 if(!google.maps.places?.Autocomplete)return;
 try{
  // Widget de la V6, recherche élargie à tous les pays européens.
  autocomplete=new google.maps.places.Autocomplete($('searchInput'),{fields:['geometry','formatted_address','address_components'],types:['geocode'],bounds:EUROPE_BOUNDS});
  autocomplete.addListener('place_changed',()=>{if(Date.now()<suppressAutocompleteUntil){$('searchInput').value=explicitSearchQuery??$('searchInput').value;updateClearButton();return;}const place=autocomplete.getPlace();if(!usePlace(place)){lastSelectedAt=Date.now();searchPartners();}});
 }catch(error){console.warn('Autocomplete unavailable; manual search remains available.',error);}
}
function keepMobileSearchVisible(){if(matchMedia('(max-width:760px)').matches)setTimeout(()=>$('searchForm').scrollIntoView({block:'start',behavior:'auto'}),120);}
function searchPartners(){
 const query=$('searchInput').value.trim();if(!query)return reset();
 if(!geocoder){$('status').textContent=t.mapError;return;}
 const id=++searchRequest;clearTimeout(geocodeTimer);$('searchBtn').disabled=true;$('status').textContent=searchMessages[lang].searching;
 // Numeric postal codes can belong to several countries: use Europe as a bias, never force Belgium.
 const request=/^\d{4,5}$/.test(query)?{componentRestrictions:{postalCode:query},bounds:EUROPE_BOUNDS,region:'be'}:{address:query,bounds:EUROPE_BOUNDS,region:'be'};
 const finish=(results,status)=>{
  if(id!==searchRequest)return;
  clearTimeout(geocodeTimer);$('searchBtn').disabled=false;
  if(status!=='OK'||!results?.length){$('status').textContent=status==='ZERO_RESULTS'?t.notFound:searchMessages[lang].unavailable;return;}
  const valid=results.find(countryAllowed);if(!valid){$('status').textContent=searchMessages[lang].outside;return;}
  isSearchMode=true;const loc=valid.geometry.location;near(loc.lat(),loc.lng());$('list').scrollTop=0;keepMobileSearchVisible();
 };
 geocodeTimer=setTimeout(()=>{if(id===searchRequest){searchRequest++;$('searchBtn').disabled=false;$('status').textContent=searchMessages[lang].unavailable;}},15000);
 try{geocoder.geocode(request,finish);}catch{finish([], 'ERROR');}
}
$('clearBtn').setAttribute('aria-label',searchMessages[lang].clear);updateClearButton();
$('searchInput').addEventListener('input',()=>{lastSelectedAt=0;clearTimeout(pendingSearchTimer);searchRequest++;clearTimeout(geocodeTimer);$('searchBtn').disabled=false;updateClearButton();});
$('clearBtn').addEventListener('click',()=>{reset();$('searchInput').focus();});$('resetBtn').addEventListener('click',reset);
$('searchBtn').addEventListener('pointerdown',()=>{explicitSearchQuery=$('searchInput').value.trim();suppressAutocompleteUntil=Date.now()+1000;lastSelectedAt=0;});
$('searchForm').addEventListener('submit',e=>{
 e.preventDefault();clearTimeout(pendingSearchTimer);
 // Let Google's Enter selection finish before starting a second geocoding request.
 const explicit=Date.now()<suppressAutocompleteUntil?explicitSearchQuery:null;
 pendingSearchTimer=setTimeout(()=>{if(explicit!==null){$('searchInput').value=explicit;searchPartners();}else if(Date.now()-lastSelectedAt>350)searchPartners();},100);
});
$('geoBtn').addEventListener('click',()=>{
 if(!navigator.geolocation){$('status').textContent=t.geoError;return;}
 const id=++searchRequest;clearTimeout(geocodeTimer);$('searchBtn').disabled=false;$('geoBtn').disabled=true;
 navigator.geolocation.getCurrentPosition(p=>{$('geoBtn').disabled=false;if(id===searchRequest){isSearchMode=true;near(p.coords.latitude,p.coords.longitude);$('list').scrollTop=0;keepMobileSearchVisible();}},()=>{$('geoBtn').disabled=false;if(id===searchRequest)$('status').textContent=t.geoError;},{timeout:12000,maximumAge:60000});
});
window.initMap=()=>{map=new google.maps.Map($('map'),{center:{lat:50.6,lng:4.6},zoom:8,mapTypeControl:false,streetViewControl:false,fullscreenControl:true,gestureHandling:'cooperative',styles:[{featureType:'poi',stylers:[{visibility:'off'}]},{featureType:'transit',stylers:[{visibility:'off'}]},{elementType:'geometry',stylers:[{saturation:-100},{lightness:15}]},{elementType:'labels.text.fill',stylers:[{color:'#626265'}]},{featureType:'water',elementType:'geometry',stylers:[{color:'#dedee0'}]}]});geocoder=new google.maps.Geocoder();popup=new google.maps.InfoWindow({headerDisabled:true});initAutocomplete();map.addListener("click",()=>popup.close());map.addListener("idle",updateVisibleList);if(searchOrigin)near(searchOrigin.lat,searchOrigin.lng,false);else render(partners);};
window.gm_authFailure=()=>{$('status').textContent=t.mapError;};
const syncMessages={
 fr:{loading:'Chargement des partenaires…',stale:'Actualisation indisponible. Les dernières coordonnées chargées restent affichées.',error:'Impossible de charger les partenaires. Veuillez réessayer dans quelques instants.'},
 en:{loading:'Loading partners…',stale:'Refresh unavailable. The last loaded contact details are still displayed.',error:'Unable to load partners. Please try again shortly.'},
 nl:{loading:'Partners laden…',stale:'Vernieuwen is niet mogelijk. De laatst geladen contactgegevens blijven zichtbaar.',error:'De partners kunnen niet worden geladen. Probeer het over enkele ogenblikken opnieuw.'}
};
async function load(){
 if(loadingData)return;
 loadingData=true;
 if(!hasLoaded)$('status').textContent=syncMessages[lang].loading;
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),20000);
 try{
  const response=await fetch(CSV_URL,{cache:'no-store',signal:controller.signal,credentials:'omit'});
  if(!response.ok)throw new Error('HTTP '+response.status);
  const updated=parsePartners(await response.text());
  const changed=JSON.stringify(updated)!==JSON.stringify(partners);
  partners=updated;lastSuccessfulLoad=Date.now();
  if(changed||!hasLoaded){if(searchOrigin)near(searchOrigin.lat,searchOrigin.lng,!hasLoaded);else render(partners,!hasLoaded);}
  hasLoaded=true;$('status').textContent=partners.length?'':t.empty;
 }catch{
  $('status').textContent=hasLoaded?syncMessages[lang].stale:syncMessages[lang].error;
 }finally{clearTimeout(timeout);loadingData=false;}
}
load();
setInterval(()=>{if(!document.hidden)load();},REFRESH_INTERVAL_MS);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastSuccessfulLoad>REFRESH_INTERVAL_MS)load();});
const mapsScript=document.createElement('script');mapsScript.src=`https://maps.googleapis.com/maps/api/js?key=AIzaSyA99vS9dilMniBjmF11LwQhfZuCc-9brAY&libraries=places&callback=initMap&loading=async&language=${lang}&region=BE`;mapsScript.async=true;mapsScript.onerror=()=>{$('status').textContent=t.mapError;};document.head.append(mapsScript);

// Equal dimensions per display context, measured from complete text (no clipping).
let sizingFrame;
function scheduleCardSizing(){cancelAnimationFrame(sizingFrame);sizingFrame=requestAnimationFrame(sizePartnerCards);}
function sizePartnerCards(){
 const root=document.documentElement;
 for(const prefix of ['list','popup'])for(const slot of ['title','address','actions'])root.style.removeProperty('--'+prefix+'-'+slot+'-height');
 const maxHeight=nodes=>Math.ceil(Math.max(0,...Array.from(nodes,n=>n.getBoundingClientRect().height)));
 for(const [slot,selector] of [['title','h2'],['address','.address'],['actions','.card-actions']])root.style.setProperty('--list-'+slot+'-height',maxHeight(document.querySelectorAll('#list .card '+selector))+'px');
 const width=Math.max(150,Math.min(340,$('map').clientWidth-64));
 root.style.setProperty('--popup-width',width+'px');
 const probe=document.createElement('div');probe.className='popup-sizing';probe.setAttribute('aria-hidden','true');probe.inert=true;
 probe.innerHTML=partners.map(p=>'<div class="popup">'+cardBody(p)+'</div>').join('');document.body.append(probe);
 for(const [slot,selector] of [['title','h2'],['address','.address'],['actions','.card-actions']])root.style.setProperty('--popup-'+slot+'-height',maxHeight(probe.querySelectorAll(selector))+'px');
 probe.remove();
}
window.addEventListener('resize',scheduleCardSizing);
document.fonts?.ready.then(scheduleCardSizing);

// Allow the Odoo parent to fit the complete locator on mobile (no iframe scrollbar).
let lastEmbedHeight=0;
function reportEmbedHeight(){
 if(window.parent===window)return;
 const height=Math.ceil(document.querySelector('.locator').getBoundingClientRect().height);
 if(height!==lastEmbedHeight){lastEmbedHeight=height;window.parent.postMessage({type:'decilo-partners-height',height},'*');}
}
new ResizeObserver(reportEmbedHeight).observe(document.querySelector('.locator'));
window.addEventListener('load',reportEmbedHeight);
