import {readFileSync} from 'node:fs'
import {analyze} from './adjust.mjs'
const jobs=JSON.parse(readFileSync(0,'utf8'))
console.log(JSON.stringify(jobs.map(({edges,budget})=>analyze(edges,budget))))
