'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const local=path.join(__dirname,'project.json');
const config=fs.existsSync(local)?require(local):{};
module.exports={
  configured:fs.existsSync(local),
  home:process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),
  root:__dirname,exclude:[],goal:'跟踪项目决策、验证结果和待解决问题。',auto:false,
  ...config
};
