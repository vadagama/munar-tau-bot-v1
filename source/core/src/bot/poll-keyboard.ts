import type { PollOption } from "../domains/polls/input.ts";
import { messageButton } from "../templates/message.ts";
import type { TemplateStore } from "../templates/store.ts";
import { btn } from "./keyboard.ts";
import type { Lang } from "./text.ts";

export function pollOptionRows(
  options: readonly PollOption[],
  lang: Lang,
  templates: TemplateStore | undefined,
  callback: (index: number, long: boolean) => string,
) {
  return options.map(({label},index)=>{
    const long=label.length>64;
    const caption=messageButton(templates,lang,"polls.controls",long?"long_option":"option",{label,number:index+1});
    return [btn(caption,callback(index,long))];
  });
}
