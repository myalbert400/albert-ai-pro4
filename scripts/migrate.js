require('dotenv').config();
const fs=require('fs'),path=require('path'),{Pool}=require('pg');
(async()=>{
 if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required');
 const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='require'?{rejectUnauthorized:true}:undefined});
 try{
  const dir=path.join(__dirname,'..','migrations');
  const files=fs.readdirSync(dir).filter(f=>/^\d+.*\.sql$/.test(f)).sort();
  for(const f of files){await pool.query(fs.readFileSync(path.join(dir,f),'utf8'));console.log('Applied '+f);}
 }finally{await pool.end();}
})().catch(e=>{console.error(e.message);process.exit(1);});
