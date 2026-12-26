import {solve} from './engine.js';
import {reviewLayout} from './layout-review.js';
import {addStudyEvidence} from './study-evidence.js';
export function solveStudy(input,evidence){
  const result=addStudyEvidence(solve(input,evidence),evidence);
  if(result.valid)for(const design of result.designs)reviewLayout(input,design);
  const brief=input.designBrief??evidence?.designBrief;
  if(result.valid&&brief){
    if(brief.context?.siting){
      const {obstacles,...summary}=brief.context.siting;
      result.designBrief={...brief,context:{...brief.context,siting:summary}};
    }else result.designBrief=brief;
  }
  return result;
}
