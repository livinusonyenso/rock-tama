import {readdir,readFile} from "node:fs/promises";
import {join} from "node:path";
/**
 * Real distributor authentication through the same-origin gateway (D-134). Needs the local Compose API
 * (API_URL, default http://127.0.0.1:4000) with AUTH_ORIGIN allowing this server's origin.
 * Locally every request reaches Express from one gateway address, so each run is kept within the shared limits:
 * 6 registrations (limit 10 per hour) and 11 failed logins (limit 30 per 15 minutes). Use a separate test
 * database for repeat runs so the shared gateway rate-limit history does not affect results. The desktop journeys share
 * one account, registered first on desktop; rate-limit and spoofing checks use unregistered emails, which are
 * limited exactly like real ones. Accounts use rocktama-c3b-<run>-*@example.test, so they can be removed after a run.
 */
export function distributorAuthJourneys(){
 const run=Date.now().toString(36);
 const email=label=>`rocktama-c3b-${run}-${label}@example.test`;
 const password="C3B browser test passphrase";
 // One page for every journey: the verifier runs journeys page by page, so this keeps them in the order below.
 const base={kind:"functional",page:"accountLogin",viewports:["desktop"]};
 const submitReady={waitFor:"document.querySelector('main button[type=submit]')?.disabled===false"};
 const choose=(field,value)=>({evaluate:`(()=>{const e=document.querySelector('#auth-${field}');const proto=e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));return true})()`});
 const typeAll=fields=>Object.entries(fields).map(([field,text])=>({type:{selector:`#auth-${field}`,text}}));
 // Fields per registration step, in order. Phones show one step at a time (Next between steps); wider screens show all
 // steps at once, where `advance` does nothing because the Next button is hidden.
 const about={customer:["name","phone"],driver:["name","phone","dateOfBirth"],distributor:["name","position","phone"]};
 const address=["street","city","state"],signIn=["email","password","confirmPassword"];
 const stepFields={customer:[about.customer,address,signIn],
  driver:[about.driver,["idType","idNumber","licenceExpiry"],address,["vehicleType","plateNumber","operatingArea","availability"],signIn],
  distributor:[about.distributor,["company","businessType","cacNumber"],address,["supplyAreas","monthlyVolume","hasStorage","hasVehicle"],signIn]};
 const advance={evaluate:"(()=>{const next=document.querySelector('[data-step-next]');if(next&&next.offsetParent)next.click();return true})()"};
 const fillForm=(type,address,secret,{text={},chosen={},radios=[]})=>{
  const typed={street:"12 Zik Avenue",city:"Enugu",...text,email:address,password:secret,confirmPassword:secret};
  const picked={...chosen,state:"Enugu"};
  const fill=name=>name in picked?[choose(name,picked[name]),{wait:50}]:name in typed?[{type:{selector:`#auth-${name}`,text:typed[name]}}]:radios.filter(id=>id.startsWith(`${name}-`)).map(id=>({click:`#auth-${id}`}));
  return [{clearCookies:true},{navigate:`/account/register?type=${type}`},submitReady,
   ...stepFields[type].flatMap(fields=>[...fields.flatMap(fill),advance,{wait:50}]),
   {check:"input[name=consent]"},{click:"main button[type=submit]"},{waitFor:`document.querySelector('[data-registration-received]')?.dataset.registrationReceived===${JSON.stringify(type)}`}];
 };
 const register=(address,secret=password)=>fillForm("distributor",address,secret,{
  text:{name:"Ada Okafor",position:"Owner",phone:"+234 803 123 4567",company:"Okafor Water Supply",cacNumber:"RC 123456",supplyAreas:"Enugu and Nsukka"},
  chosen:{businessType:"wholesaler",monthlyVolume:"50_200"},radios:["hasStorage-yes","hasVehicle-no"]});
 const login=(address,secret=password)=>[{navigate:"/account/login"},submitReady,{type:{selector:"#auth-email",text:address}},{type:{selector:"#auth-password",text:secret}},{click:"main button[type=submit]"}];
 const main=email("main");
 const toDashboard={waitFor:"location.pathname==='/account/dashboard' && !!document.querySelector('[data-account-status]')"};
 const wrongAttempt=[{type:{selector:"#auth-password",text:"an incorrect passphrase"}},{click:"main button[type=submit]"},{wait:400},{waitFor:"document.querySelector('main button[type=submit]').disabled===false && !!document.querySelector('main [role=alert]')"}];
 const origin=baseUrl=>new URL(baseUrl).origin;
 const gateway=(baseUrl,action,{method="POST",body,headers={}}={})=>fetch(`${baseUrl}/api/v1/auth/${action}`,{method,headers:{origin:origin(baseUrl),...(body?{"content-type":"application/json"}:{}),...headers},body:body&&JSON.stringify(body),redirect:"manual"});
 // D-137: customers and drivers register through the same page with ?type=…
 const personal={name:"Chidi Eze",phone:"+234 803 765 4321"};
 const registerAs=(type,address)=>type==="driver"
  ? fillForm("driver",address,password,{text:{...personal,idNumber:"123 4567 8901",plateNumber:"abc-123de",operatingArea:"Awka, Nnewi"},
    chosen:{idType:"nin",dateOfBirth:"1990-05-17",vehicleType:"tricycle",availability:"part_time"}})
  : fillForm(type,address,password,{text:personal});
 const customer=email("customer"),driver=email("driver");
 const customerPath=section=>`/account/dashboard/${section}`;
 const customerPage=(section,selector)=>({waitFor:`location.pathname===${JSON.stringify(customerPath(section))} && [...document.querySelectorAll(${JSON.stringify(selector)})].some(panel=>panel.checkVisibility())`});
 const customerLink=section=>({click:`main nav[aria-label="Dashboard"] a[href="${customerPath(section)}"]`});
 const driverPage=(path,selector)=>({waitFor:`location.pathname===${JSON.stringify(path)} && document.querySelector('main[data-dashboard-role=driver] ${selector}')?.checkVisibility() && document.querySelectorAll('[data-dashboard-panel]').length===1 && document.querySelector('main nav a[aria-current=page]')?.getAttribute('href')===${JSON.stringify(path)}`});
 const driverLink=path=>({click:`main nav[aria-label="Dashboard"] a[href="${path}"]`});
 const registration=address=>({email:address,password,name:"Gateway Check",company:"Example Supplies",phone:"+234 803 123 4567",location:"Enugu, Enugu State",consent:true});
 return [
 {...base,name:"auth-register",actions:register(main),expect:[{name:"registration shows a received message without claiming a new account",js:"document.querySelector('[data-registration-received]').textContent.includes('Application received') && document.querySelector('[data-registration-received]').textContent.includes('If this email can be registered') && !/created|welcome/i.test(document.querySelector('[data-registration-received]').textContent) && !document.querySelector('#auth-password')"}]},
 {...base,name:"auth-register-duplicate",actions:[...register(main,"a replacement passphrase attempt"),...login(main),toDashboard],expect:[{name:"duplicate registration looks identical and cannot replace the original password",js:"location.pathname==='/account/dashboard' && document.querySelector('[data-account-status]').dataset.accountStatus==='pending'"}]},
 {...base,name:"auth-login-invalid",actions:[{clearCookies:true},...login(main,"an incorrect passphrase"),{wait:400},{waitFor:"!!document.querySelector('main [role=alert]')"}],expect:[{name:"wrong password stays on login with a generic message",js:"location.pathname==='/account/login' && document.querySelector('main [role=alert]').textContent==='Email or password is incorrect.' && document.querySelector('#auth-password').value!=='C3B browser test passphrase'"}]},
 {...base,name:"auth-pending-dashboard",selector:"main",actions:[
  {clearCookies:true},...login(main),toDashboard,
  {evaluate:"window.pendingOverview=document.querySelector('[data-account-status=pending] h2')?.textContent==='Application pending review' && !document.querySelector('#account-profile');window.distributorSidebar=document.querySelector('main aside');true"},
  customerLink("profile"),customerPage("profile","#account-profile"),
 ],expect:[
  {name:"pending distributor sees the review state and their profile on separate pages with a shared sidebar",js:"window.pendingOverview && document.querySelector('main aside')===window.distributorSidebar && document.querySelectorAll('[data-dashboard-panel]').length===1 && !document.querySelector('#dashboard-overview,#sample-orders') && ['Okafor Water Supply','+234 803 123 4567','12 Zik Avenue, Enugu, Enugu','Wholesaler','RC123456','Pending review'].every(text=>document.querySelector('#account-profile').textContent.includes(text))"},
  {name:"the session cookie is HttpOnly (not readable by page scripts)",js:"!document.cookie.includes('rocktama_session')"}]},
 {...base,name:"auth-account-route",actions:[{clearCookies:true},...login(main),toDashboard,{navigate:"/account"},{waitFor:"location.pathname==='/account/dashboard'"}],expect:[{name:"/account resolves a real session to the dashboard",js:"!!document.querySelector('[data-account-status]')"}]},
 {...base,name:"auth-pending-responsive",selector:"main",viewports:["small","mobile","tablet"],actions:[...register(email("responsive")),...login(email("responsive")),toDashboard,customerLink("profile"),customerPage("profile","#account-profile")],expect:[{name:"pending distributors see their own profile in the active panel without horizontal overflow",js:"document.querySelector('#account-profile').textContent.includes('Okafor Water Supply') && document.querySelectorAll('[data-dashboard-panel]').length===1 && document.documentElement.scrollWidth<=innerWidth+1"}]},
 {...base,name:"auth-logout",actions:[{clearCookies:true},...login(main),toDashboard,{click:"[data-logout]"},{waitFor:"location.pathname==='/account/login'"},{navigate:"/account/dashboard"},{waitFor:"location.pathname==='/account/login'"}],expect:[{name:"logout ends the server session; the dashboard then redirects to login",js:"!!document.querySelector('form[aria-label=\"Account login\"]') && !document.querySelector('[data-account-status]')"}]},
 {...base,name:"auth-expired-session",actions:[{clearCookies:true},{navigate:"/account/login"},{evaluate:"document.cookie='rocktama_session='+'A'.repeat(43)+'; path=/';true"},{navigate:"/account/dashboard"},{waitFor:"location.pathname==='/account/login'"}],expect:[{name:"an unknown or expired session token is treated as signed out",js:"!!document.querySelector('form[aria-label=\"Account login\"]')"}]},
 {...base,name:"auth-unauthenticated",viewports:["mobile","desktop"],actions:[{clearCookies:true},{navigate:"/account/dashboard"},{waitFor:"location.pathname==='/account/login'"},{navigate:"/account"},{waitFor:"location.pathname==='/account/login'"}],expect:[{name:"dashboard and account routes require a session",js:"!!document.querySelector('form[aria-label=\"Account login\"]')"}]},
 {...base,name:"auth-rate-limit",actions:[{clearCookies:true},...login(email("limit"),"an incorrect passphrase"),{wait:400},{waitFor:"!!document.querySelector('main [role=alert]')"},...wrongAttempt,...wrongAttempt,...wrongAttempt,...wrongAttempt,{type:{selector:"#auth-password",text:password}},{click:"main button[type=submit]"},{wait:400},{waitFor:"document.querySelector('main [role=alert]')?.textContent.startsWith('Too many attempts')"}],expect:[{name:"after five failures the next attempt is refused with a wait time (unknown emails are limited like real ones)",js:"location.pathname==='/account/login' && /^Too many attempts\\. Please try again in \\d+ minutes?\\.$/.test(document.querySelector('main [role=alert]').textContent)"}]},
 {...base,name:"auth-register-picker",selector:"main",viewports:["mobile","desktop"],actions:[{clearCookies:true},{navigate:"/account/register"},submitReady],expect:[
  {name:"registration defaults to Customer and offers exactly customer, driver and distributor (never admin)",js:"[...document.querySelectorAll('[data-account-type-option]')].map(a=>a.dataset.accountTypeOption).join()==='customer,driver,distributor' && document.querySelector('[data-account-type-option=customer]').getAttribute('aria-current')==='page' && document.querySelector('form').dataset.accountType==='customer' && !document.querySelector('#auth-company') && !document.querySelector('#auth-vehicleType') && !/admin/i.test(document.querySelector('main').textContent)"},
  {name:"each option is a shareable link to its own form",js:"[...document.querySelectorAll('[data-account-type-option]')].map(a=>a.getAttribute('href')).join()==='/account/register?type=customer,/account/register?type=driver,/account/register?type=distributor'"},
  {name:"no horizontal overflow",js:"document.documentElement.scrollWidth<=innerWidth+1"}]},
 {...base,name:"auth-register-driver-form",selector:"main",viewports:["mobile","desktop"],actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady],expect:[
  {name:"?type=driver selects Driver: identification, address, vehicle sections; no business fields; logistics panel",js:"document.querySelector('[data-account-type-option=driver]').getAttribute('aria-current')==='page' && [...document.querySelectorAll('form legend')].map(l=>l.textContent).join('|')==='About you|Identification|Home address|Vehicle and availability|Sign-in details' && document.querySelector('#auth-vehicleType')?.required && [...document.querySelectorAll('#auth-vehicleType option')].map(o=>o.value).join()===',motorcycle,tricycle,van,truck' && [...document.querySelectorAll('#auth-idType option')].map(o=>o.value).join()===',nin,drivers_licence' && document.querySelectorAll('#auth-state option').length===38 && !!document.querySelector('#auth-dateOfBirth') && !document.querySelector('#auth-company') && document.querySelector('[data-account-panel]').textContent.includes('ROCK-TAMA LOGISTICS') && document.querySelector('main button[type=submit]').textContent==='Apply as a driver'"},
  {name:"no horizontal overflow",js:"document.documentElement.scrollWidth<=innerWidth+1"}]},
 {...base,name:"auth-register-switch-type",actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady,{click:"[data-account-type-option=distributor]"},{waitFor:"location.search==='?type=distributor' && !!document.querySelector('#auth-company')"}],expect:[
  {name:"choosing Distributor swaps the form: business sections shown, ID and vehicle gone, distributor panel",js:"document.querySelector('form').dataset.accountType==='distributor' && [...document.querySelectorAll('form legend')].map(l=>l.textContent).filter(t=>!t.startsWith('Do you')).join('|')==='About you|Your business|Business address|Supply|Sign-in details' && !document.querySelector('#auth-vehicleType,#auth-idType') && document.querySelector('[data-account-panel]').textContent.includes('ROCK-TAMA DISTRIBUTORS') && document.querySelector('main button[type=submit]').textContent==='Create distributor account'"}]},
 {...base,name:"auth-register-sections",actions:[{clearCookies:true},{navigate:"/account/register"},submitReady],expect:[
  {name:"customer form: About you, Delivery address, Sign-in details (no ID, vehicle or business fields)",js:"[...document.querySelectorAll('form legend')].map(l=>l.textContent).join('|')==='About you|Delivery address|Sign-in details' && !document.querySelector('#auth-idType,#auth-vehicleType,#auth-company,#auth-dateOfBirth')"},
  {name:"distributor form (?type=distributor): contact position, business type, optional CAC, supply questions",server:async({baseUrl})=>{const html=await (await fetch(`${baseUrl}/account/register?type=distributor`)).text();return ['About you','Your business','Business address','Supply','Sign-in details','auth-position','auth-businessType','auth-cacNumber','(optional)','auth-supplyAreas','auth-monthlyVolume','auth-hasStorage-yes','auth-hasVehicle-no'].every(t=>html.includes(t))&&!html.includes('auth-idType');}}]},
 {...base,name:"auth-register-driver-licence",actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady,choose("idType","drivers_licence"),{waitFor:"!!document.querySelector('#auth-licenceExpiry')"}],expect:[
  {name:"choosing Driver's licence asks for the licence number and its expiry date; NIN does not",js:"document.querySelector('label[for=auth-idNumber]').textContent.startsWith('Driver’s licence number') && document.querySelector('#auth-licenceExpiry').type==='date' && document.querySelector('#auth-licenceExpiry').required"}]},
 {...base,name:"auth-register-driver-checks",actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady,
  ...typeAll({name:"Young Rider",phone:"+234 803 765 4321",street:"1 Road",city:"Awka",plateNumber:"ABC123DE",operatingArea:"Awka",email:email("underage"),password,confirmPassword:password}),
  choose("idType","nin"),{wait:50},...typeAll({idNumber:"12345678901"}),choose("dateOfBirth","2015-01-01"),choose("vehicleType","motorcycle"),choose("availability","weekends"),choose("state","Anambra"),
  {check:"input[name=consent]"},{click:"main button[type=submit]"},{waitFor:"!!document.querySelector('main [role=alert]')"}],expect:[
  {name:"an under-18 driver is stopped before anything is sent",js:"document.querySelector('main [role=alert]').textContent==='Drivers must be between 18 and 80 years old.' && !document.querySelector('[data-registration-received]')"}]},
 {...base,name:"auth-register-steps-start",selector:"main",viewports:["small","mobile"],actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady,{click:"[data-step-next]"},{wait:200}],expect:[
  {name:"phones show step 1 of 5 only, with the type picker; consent and submit wait for the last step",js:"document.querySelector('[data-register-progress]').dataset.registerProgress==='1/5' && document.querySelector('[data-register-progress]').textContent==='Step 1 of 5 · About you' && [...document.querySelectorAll('form [data-step]')].filter(f=>f.offsetParent).map(f=>f.dataset.step).join()==='0' && !!document.querySelector('[data-account-type-option]').offsetParent && !document.querySelector('main button[type=submit]').offsetParent && !document.querySelector('input[name=consent]').offsetParent && !document.querySelector('[data-step-back]')"},
  {name:"Next with empty required fields stays on step 1 and sends nothing",js:"document.querySelector('[data-register-progress]').dataset.registerProgress==='1/5' && !document.querySelector('[data-registration-received]')"},
  {name:"no horizontal overflow",js:"document.documentElement.scrollWidth<=innerWidth+1"}]},
 {...base,name:"auth-register-steps-checks",selector:"main",viewports:["mobile"],actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady,
  ...typeAll({name:"Young Rider",phone:"+234 803 765 4321"}),choose("dateOfBirth","2015-01-01"),{click:"[data-step-next]"},{waitFor:"!!document.querySelector('main [role=alert]')"},
  {evaluate:"window.__underage=document.querySelector('main [role=alert]').textContent+'|'+document.querySelector('[data-register-progress]').dataset.registerProgress;true"},
  choose("dateOfBirth","1990-05-17"),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='2/5'"},
  {evaluate:"window.__focused=document.activeElement===document.querySelector('[data-register-progress]');window.__picker=!!document.querySelector('[data-account-type-option]').offsetParent;true"},
  choose("idType","nin"),{wait:50},...typeAll({idNumber:"123"}),{click:"[data-step-next]"},{waitFor:"document.querySelector('main [role=alert]')?.textContent==='Your NIN has 11 digits.'"},
  {click:"[data-step-back]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='1/5'"}],expect:[
  {name:"an under-18 date of birth is caught on step 1, before moving on",js:"window.__underage==='Drivers must be between 18 and 80 years old.|1/5'"},
  {name:"after Next, focus moves to the new step heading and the type picker is hidden",js:"window.__focused===true && window.__picker===false"},
  {name:"a short NIN is caught on the Identification step",js:"!document.querySelector('[data-registration-received]')"},
  {name:"Back returns to step 1 with what was typed kept and the error cleared",js:"document.querySelector('#auth-name').value==='Young Rider' && document.querySelector('#auth-dateOfBirth').value==='1990-05-17' && !document.querySelector('main [role=alert]') && document.querySelector('#auth-idNumber').value==='123'"}]},
 {...base,name:"auth-register-driver-ids",selector:"main",viewports:["mobile"],actions:[{clearCookies:true},{navigate:"/account/register?type=driver"},submitReady,
  ...typeAll({name:"Ada Rider",phone:"+234 803 765 4321"}),choose("dateOfBirth","1990-05-17"),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='2/5'"},
  choose("idType","drivers_licence"),{waitFor:"!!document.querySelector('#auth-licenceExpiry')"},choose("idNumber","ABC12345678"),choose("licenceExpiry","2030-01-31"),{click:"[data-step-next]"},
  {waitFor:"!!document.querySelector('main [role=alert]')"},{evaluate:"window.__badLicence=document.querySelector('main [role=alert]').textContent+'|'+document.querySelector('[data-register-progress]').dataset.registerProgress;true"},
  choose("idNumber","akw 06968 aa2"),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='3/5'"},
  ...typeAll({street:"12 Zik Avenue",city:"Awka"}),choose("state","Anambra"),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='4/5'"},
  choose("vehicleType","van"),choose("availability","weekends"),...typeAll({operatingArea:"Awka"}),choose("plateNumber","A"),{click:"[data-step-next]"},{waitFor:"!!document.querySelector('main [role=alert]')"},
  {evaluate:"window.__badPlate=document.querySelector('main [role=alert]').textContent+'|'+document.querySelector('[data-register-progress]').dataset.registerProgress;true"},
  choose("plateNumber","ABC/123.DE"),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='5/5'"},{click:"[data-step-back]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='4/5'"}],expect:[
  {name:"a licence number in another format is refused on the Identification step",js:"window.__badLicence==='Enter your licence number as printed on the card, for example AKW06968AA2.|2/5'"},
  {name:"a Nigerian licence number like AKW06968AA2 (spaces and lower case allowed) moves on",js:"document.querySelector('#auth-idNumber').value==='akw 06968 aa2'"},
  {name:"a one-character plate is refused with the plate message",js:"window.__badPlate==='Enter your vehicle’s plate number (letters and numbers), for example ABC-123DE.|4/5'"},
  {name:"a plate typed with slashes and dots (ABC/123.DE) moves on",js:"document.querySelector('#auth-plateNumber').value==='ABC/123.DE' && !document.querySelector('[data-registration-received]')"},
  {name:"the plate field is labelled as the vehicle's plate, not the licence",js:"document.querySelector('label[for=auth-plateNumber]').textContent.startsWith('Vehicle plate number') && /Not your licence number\./.test(document.querySelector('#auth-plateNumber-hint').textContent)"}]},
 {...base,name:"auth-register-steps-last",selector:"main",viewports:["mobile"],actions:[{clearCookies:true},{navigate:"/account/register"},submitReady,
  ...typeAll({name:"Chidi Eze",phone:"+234 803 765 4321"}),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='2/3'"},
  ...typeAll({street:"12 Zik Avenue",city:"Enugu"}),choose("state","Enugu"),{click:"[data-step-next]"},{waitFor:"document.querySelector('[data-register-progress]').dataset.registerProgress==='3/3'"}],expect:[
  {name:"the last step shows sign-in details, consent, Create account and Back; Next is gone",js:"document.querySelector('[data-register-progress]').textContent==='Step 3 of 3 · Sign-in details' && !!document.querySelector('#auth-email').offsetParent && !!document.querySelector('input[name=consent]').offsetParent && !!document.querySelector('main button[type=submit]').offsetParent && !!document.querySelector('[data-step-back]').offsetParent && !document.querySelector('[data-step-next]')"},
  {name:"no horizontal overflow",js:"document.documentElement.scrollWidth<=innerWidth+1"}]},
 {...base,name:"auth-register-desktop-full",selector:"main",viewports:["tablet","desktop"],actions:[{clearCookies:true},{navigate:"/account/register?type=distributor"},submitReady],expect:[
  {name:"tablet and desktop keep the whole form on one page: all five sections, submit, no step controls",js:"[...document.querySelectorAll('form [data-step]')].filter(f=>f.offsetParent).length===5 && !!document.querySelector('main button[type=submit]').offsetParent && !!document.querySelector('input[name=consent]').offsetParent && !document.querySelector('[data-register-progress]').offsetParent && !document.querySelector('[data-step-next]').offsetParent"},
  {name:"sections after the first keep their divider line",js:"getComputedStyle(document.querySelector('form [data-step=\"0\"]')).borderTopWidth==='0px' && getComputedStyle(document.querySelector('form [data-step=\"1\"]')).borderTopWidth==='1px'"}]},
 {...base,name:"auth-customer-journey",selector:"main",viewports:["mobile","desktop"],actions:[
  ...registerAs("customer",customer),...login(customer),customerPage("overview","#dashboard-overview"),
  {evaluate:"window.customerSidebar=document.querySelector('main aside');window.customerApproved=!!document.querySelector('[data-account-status=approved]');true"},
  customerLink("orders"),customerPage("orders","#my-orders"),
  {evaluate:"window.customerOrdersPage=!document.querySelector('#account-profile,#dashboard-overview') && document.querySelectorAll('[data-dashboard-panel]').length===1 && document.querySelector('main [aria-current=page]')?.textContent==='My orders';true"},
  customerLink("profile"),customerPage("profile","#account-profile"),
  {evaluate:"window.customerProfilePage=document.querySelector('#account-profile').textContent.includes('12 Zik Avenue, Enugu, Enugu') && document.querySelector('#account-profile').textContent.includes('Customer') && !document.querySelector('#my-orders,#dashboard-overview') && document.querySelector('main [aria-current=page]')?.textContent==='My profile';true"},
  {evaluate:"history.back();true"},customerPage("orders","#my-orders"),
  customerLink("support"),customerPage("support","#dashboard-support-heading"),
  {evaluate:"window.customerSameSidebar=window.customerSidebar===document.querySelector('main aside');sessionStorage.setItem('customerDashboardJourney',JSON.stringify([window.customerApproved,window.customerOrdersPage,window.customerProfilePage,window.customerSameSidebar]));true"},
  {navigate:customerPath("profile")},customerPage("profile","#account-profile"),
 ],expect:[
  {name:"nested pages replace the main content, mark their sidebar link and preserve the sidebar when navigating",js:"JSON.parse(sessionStorage.getItem('customerDashboardJourney')).every(Boolean) || sessionStorage.getItem('customerDashboardJourney')"},
  {name:"a direct visit to the profile shows the customer’s own data and no other dashboard panels",js:"document.querySelector('#account-profile').textContent.includes('12 Zik Avenue, Enugu, Enugu') && !document.querySelector('#my-orders,#dashboard-overview') && document.querySelector('main [aria-current=page]')?.textContent==='My profile'"},
 ]},
 {...base,name:"auth-customer-nested-requires-session",viewports:["mobile","desktop"],actions:[
  {clearCookies:true},{navigate:customerPath("profile")},{waitFor:"location.pathname==='/account/login'"},
  {navigate:customerPath("orders")},{waitFor:"location.pathname==='/account/login'"},
 ],expect:[{name:"direct links to customer pages require a real session",js:"!document.querySelector('#account-profile,#my-orders') && !!document.querySelector('form[aria-label=\"Account login\"]')"}]},
 {...base,name:"auth-customer-blocked-from-driver",actions:[
  {clearCookies:true},...login(customer),customerPage("overview","#dashboard-overview"),
  {navigate:"/driver"},customerPage("overview","#dashboard-overview"),
  {navigate:"/driver/profile"},customerPage("overview","#dashboard-overview"),
 ],expect:[
  {name:"driver overview and nested profile redirect customers to their own dashboard",js:"!!document.querySelector('[data-dashboard-role=customer]') && !document.querySelector('[data-dashboard-role=driver]')"}]},
 {...base,name:"auth-driver-journey",selector:"main",viewports:["small","mobile","tablet","desktop"],actions:[
  ...registerAs("driver",driver),...login(driver),driverPage("/driver","#dashboard-overview"),
  {evaluate:"window.driverSidebar=document.querySelector('main aside');window.pendingDriver=document.querySelector('[data-account-status=pending] h2')?.textContent==='Application under review' && document.querySelector('[data-dashboard-panel]').textContent.includes('Tricycle (keke)');true"},
  driverLink("/driver/deliveries"),driverPage("/driver/deliveries","#my-deliveries"),
  {evaluate:"window.driverRestricted=document.querySelector('[data-deliveries-empty]').textContent.includes('after your application is approved') && !document.querySelector('#dashboard-overview');true"},
  driverLink("/driver/profile"),driverPage("/driver/profile","#account-profile"),
  {evaluate:"window.driverProfileData=['Tricycle (keke)','NIN •••• 8901','ABC123DE','Awka, Nnewi','Part-time','12 Zik Avenue, Enugu, Enugu'].every(text=>document.querySelector('#account-profile').textContent.includes(text)) && !document.querySelector('main').textContent.includes('12345678901');true"},
  {evaluate:"history.back();true"},driverPage("/driver/deliveries","#my-deliveries"),
  driverLink("/driver/support"),driverPage("/driver/support","#driver-support"),
 ],expect:[
  {name:"nested pages replace main content and preserve the sidebar, including back navigation",js:"window.driverSidebar===document.querySelector('main aside') && document.querySelectorAll('[data-dashboard-panel]').length===1 && !document.querySelector('#my-deliveries,#account-profile,#dashboard-overview')"},
  {name:"pending drivers see their status and delivery restriction, with registration data and masked ID in Profile",js:"window.pendingDriver && window.driverRestricted && window.driverProfileData"},
  {name:"the support channels have live destinations and the layout fits the viewport",js:"!!document.querySelector('#driver-support a[href^=\"https://wa.me/2349034018849\"]') && !!document.querySelector('#driver-support a[href^=\"mailto:\"]') && document.documentElement.scrollWidth<=innerWidth+1"}]},
 {...base,name:"auth-driver-routing",actions:[
  {clearCookies:true},...login(driver),driverPage("/driver","#dashboard-overview"),
  {navigate:"/account/dashboard"},driverPage("/driver","#dashboard-overview"),
  {navigate:customerPath("profile")},driverPage("/driver","#dashboard-overview"),
  {navigate:"/account"},driverPage("/driver","#dashboard-overview"),
  {navigate:"/driver/profile"},driverPage("/driver/profile","#account-profile"),
  {click:"[data-logout]"},{waitFor:"location.pathname==='/account/login'"},
  {navigate:"/driver/profile"},{waitFor:"location.pathname==='/account/login'"},
  {navigate:"/driver/deliveries"},{waitFor:"location.pathname==='/account/login'"},
 ],expect:[
  {name:"drivers can open a nested URL directly and all driver routes require a session after logout",js:"!!document.querySelector('form[aria-label=\"Account login\"]') && !document.querySelector('[data-dashboard-role=driver]')"}]},
 {...base,name:"auth-gateway-security",expect:[
  {name:"gateway forwards Origin: a foreign or missing Origin is refused by Express",server:async({baseUrl})=>{const foreign=await gateway(baseUrl,"login",{body:{email:"a@example.test",password:"x"},headers:{origin:"https://attacker.example"}});const missing=await fetch(`${baseUrl}/api/v1/auth/logout`,{method:"POST"});return foreign.status===403&&(await foreign.json()).error.code==="origin_forbidden"&&missing.status===403;}},
  {name:"session cookie set through the gateway is HttpOnly, SameSite=Lax, host-only; /me, logout and revocation work",server:async({baseUrl})=>{const address=email("gateway");if((await gateway(baseUrl,"register",{body:registration(address)})).status!==202)return false;const login=await gateway(baseUrl,"login",{body:{email:address,password}});const set=login.headers.getSetCookie();if(login.status!==200||set.length!==1)return false;const attrs=set[0];if(!/^rocktama_session=[A-Za-z0-9_-]{43};/.test(attrs)||!/HttpOnly/.test(attrs)||!/SameSite=Lax/.test(attrs)||/Domain=/i.test(attrs))return false;const cookie=attrs.split(";")[0];const me=await gateway(baseUrl,"me",{method:"GET",headers:{cookie:`rt_admin=not-forwarded; ${cookie}`}});const user=(await me.json()).user;const out=await gateway(baseUrl,"logout",{headers:{cookie}});const after=await gateway(baseUrl,"me",{method:"GET",headers:{cookie}});return me.status===200&&user.status==="pending"&&user.canAccessDistributorFeatures===false&&!("password_hash" in user)&&out.status===204&&after.status===401;}},
  {name:"spoofed X-Forwarded-For does not give a client fresh rate-limit buckets",server:async({baseUrl})=>{const address=email("spoof");for(let i=0;i<5;i++){const r=await gateway(baseUrl,"login",{body:{email:address,password:"an incorrect passphrase"},headers:{"x-forwarded-for":`203.0.113.${i+1}`}});if(r.status!==401)return false;}const blocked=await gateway(baseUrl,"login",{body:{email:address,password},headers:{"x-forwarded-for":"198.51.100.200"}});return blocked.status===429&&Number(blocked.headers.get("retry-after"))>0;}},
  {name:"direct Express access keeps the same Origin and session checks, with no CORS",server:async()=>{const api=process.env.API_URL??"http://127.0.0.1:4000";const noOrigin=await fetch(`${api}/api/v1/auth/logout`,{method:"POST"});const me=await fetch(`${api}/api/v1/auth/me`,{headers:{origin:"https://attacker.example"}});return noOrigin.status===403&&me.status===401&&me.headers.get("access-control-allow-origin")===null;}},
  {name:"the API address and API_URL never appear in browser bundles",server:async({root})=>{const api=new URL(process.env.API_URL??"http://127.0.0.1:4000").host;const files=[];const walk=async dir=>{for(const entry of await readdir(dir,{withFileTypes:true})){const path=join(dir,entry.name);if(entry.isDirectory())await walk(path);else if(entry.name.endsWith(".js"))files.push(path);}};await walk(join(root,".next/static"));for(const file of files){const text=await readFile(file,"utf8");if(text.includes(api)||text.includes("API_URL"))return false;}return files.length>0;}},
 ]},
 ];
}
