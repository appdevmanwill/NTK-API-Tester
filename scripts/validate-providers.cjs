/** Calls the production loopback API; never loads or decrypts stored credentials. */
(async()=>{
 const response=await fetch('http://127.0.0.1:3001/api/providers/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({includeFreeGeneration:process.argv.includes('--free')}),signal:AbortSignal.timeout(600000)});
 if(!response.ok) throw new Error('Validation request failed with HTTP '+response.status);
 const report=await response.json();
 console.log(JSON.stringify(report,null,2));
})().catch(()=>{console.error('Validation could not complete. Start the local application and check its Providers page.');process.exitCode=1;});
