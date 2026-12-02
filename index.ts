// @ts-check // для идеального кода
// @ts-nocheck // никто не идеален
/*======================================================================
                ИМПОРТЫ, КОНСТАНТЫ, БАЗОВЫЕ НАСТРОЙКИ
======================================================================*/

import "dotenv/config"; // для .env
import fs from "node:fs"; // для чтения сертификата 
import { Agent, fetch } from "undici"; // для fetch запросов
import { Bot, Keyboard, Context} from '@maxhub/max-bot-api'; // библиотека чтобы не парится с вебхуками
import { createClient } from '@supabase/supabase-js'; // база данных
import { createServer } from "node:http"; // вебхуки




//https://dev.max.ru/docs-api/methods/DELETE/chats/-chatId-/members/me
// бота можно добавить в канал, нужн овырезать эту функцию!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!


// жобавить запрет на редактирование мероприятие, если прошлое не было до конца отредактировано






const ADMIN_IDS: number[] = []; // список админов , хранится в env через запятую
for (const id of process.env.ADMIN_IDS!.split(',')) {
    ADMIN_IDS.push(Number(id.trim()));
}
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;


interface MyContext extends Context {isAdmin?: boolean;}

// сертификаты минцифр ZOOOV, без них запросы к max.api2 не дойдут (спасибо санкциям ! и некому мистеру п )
const agent = new Agent({ connect: { ca: fs.readFileSync("/home/container/Russian_Trusted_Root_CA.cer", "utf8") } }); 

// Fetch с сертификатом
const customFetch = (url, options = {}) => fetch(url, {...options, dispatcher: agent});
const bot = new Bot(process.env.MAX_BOT_TOKEN, {clientOptions: { fetch: customFetch }});




console.log("\n\n\n\n_________________________MAX test Bot запускается_________________________\n\n");



/*======================================================================
ИНТЕРФЕЙС СПИСОК КОМАНД НА " / "
======================================================================*/


bot.api.setMyCommands([
    { name: 'start', description: 'Перезапуск бота' },
    //{ name: 'main', description: 'Главное Меню' },
]);



/*======================================================================
                                БАЗА ДАННЫХ 
======================================================================*/
//структура одной краточки 

interface Event {
    id: number;
    title: string;
    status: string;
    description: string | null;
    start_date: string | null;
    image_url: string | null;
    end_date: string | null;
    price: number | null;
    source_url: string | null;
    broadcaster: string | null;
    source: string | null;
    broadcaster_url: string | null;
    age: number | null;
    type: string | null;
    address: string | null;
    external_id: string | null;
    warning: string | null;
    source2: string | null;
    source2_url: string | null;
}


const supabase = createClient(process.env.SUPABASE_URL!,process.env.SUPABASE_KEY!); //для входа в базу данных



type EditingState = {
    eventId: number;
    field: string;
    messageId: string;       // сообщение с /cancel
    eventMessageId: string;  // карточка
};

const editingEvent = new Map<number, EditingState>(); // система ключ - значение(1,2,3,4)



const fieldNames: Record<string, string> = { // ключ - значение
    title: 'название',
    description: 'описание',
    start_date: 'дата начала',
    end_date: 'дата окончания',
    price: 'цена',
    type: 'категория',
    address: 'адрес'
};


bot.use(async (ctx, next) => { //каждый раз проверяем кто юзер, если его id есть в ADMIN_IDS = он админ 
    ctx.isAdmin = ADMIN_IDS.includes(ctx.user?.user_id);
    return next();
});


/*======================================================================
                                ЛОГИРОВАНИЕ , пригоидтся потом


bot.use(async (ctx, next) => {
    console.log('\n\n\n_________________________ВХОДЯЩЕЕ_________________________');


    console.dir(ctx.update, {
        depth: null,
        colors: true
    });

    console.log('__________________________________________________________\n\n\n');

    return next();
});

/*======================================================================*/







/*======================================================================
                                SCHEDULE ДЛЯ АДМИНОВ
======================================================================*/

let scheduleRunning = false; // чтобы не было паралельного запуска, ну я хз как ещё решить эту пролбемку кроме как не испольховать флаг :\

async function schedule_admin_events(): Promise<void> {

    if (scheduleRunning) {
        console.log("!!!!!!!!!!!SCHEDULE предыдущая проверка ещё выполняется!!!!!!!!!!!!!!!!!");
        return;
    }

    scheduleRunning = true;


    console.log("____________________SCHEDULE ЗАПУСТИЛСЯ");


    const {data: state} = await supabase
        .from("bot_state")
        .select("value")
        .eq("key", "last_notified_event_id")
        .single();


    const lastId = state.value;
    console.log("__________________АЙДИ В БАЗЕ НА ОПОВЕЩЕНИЯ= ",lastId); 


    const {data: events} = await supabase
        .from("events")
        .select("*");


    const responseEvents: Event[] = events;

    console.log("________________ПРОВЕРКА ЧАСТИ КАРТОЧКИ: ",responseEvents[0].id, responseEvents[0].title, responseEvents[0].status,"длина массива = ", responseEvents.length); //тут лежат ВСЕ мероприятия


    const newEvents = responseEvents
        .filter(event => event.status != 'end' && event.id > lastId)
        .sort((a, b) => a.id - b.id); 

     console.log("______________ДЛИНА МАССИВА ПОСЛЕ ФИЛЬТРОВ = ", newEvents.length ); 

     if (newEvents.length === 0) { scheduleRunning = false; console.log("____________RETURN, НЕТУ НОВЫХ МЕРО "); return;}



    // условие ? значение_если_истина : значение_если_ложь

    /*
    try { }
    catch (error) { }
    */



    for (const event of newEvents) {


        const message = formatEventMessage(event);
 
        
        let image;


        if (event.image_url) {


            try {

                image = await bot.api.uploadImage({ url: event.image_url });

            } catch (error) {
                console.error(`0_Не удалось загрузить изображение мероприятия ${event.id}:`, error);
            }
        }



        try {
            await bot.api.sendMessageToChat(
                ADMIN_CHAT_ID,
                //0,
                message,
                {
                    format: 'markdown',
                    attachments: [
                        ...(image ? [image.toJson()] : []),
                        event_schedule_Keyboard(event)]
                },
            );
            console.log(`1_Мероприятие ${event.id} отправлено в чат админов`);
        } catch (error) {
            console.error(`1_Первая ошибка отправки мероприятия ${event.id}:`, error);


            try {
                await bot.api.sendMessageToChat(
                    ADMIN_CHAT_ID,
                    //0,
                    message,
                    {
                        format: 'markdown',
                        attachments: [
                            ...(image ? [image.toJson()] : []),
                            event_schedule_Keyboard(event)]
                    },
                );
                
                console.log(`[2_SCHEDULE] Мероприятие ${event.id} отправлено в чат админов со второй попытки`);
            } catch (error2) {
                console.error(`[2_ПРЕДФАТАЛЬНАЯ ОШИБКА] Вторая ошибка отправки мероприятия ${event.id}:`, error2);

                try {

                    await bot.api.sendMessageToChat(
                        ADMIN_CHAT_ID,
                        message,
                        {
                            format: 'markdown',
                            attachments: [
                                event_schedule_Keyboard(event)]
                        },
                    );
                    console.log(`[3_SCHEDULE] Мероприятие ${event.id} отправлено в чат админов с третьей попытки без изображения`);


                } catch (error3) {
                    console.error(`[3_ФАТАЛЬНАЯ ОШИБКА] Не удалось отправить мероприятие ${event.id} админу ${adminId}:`, error3);

                }

            }

        }


}


    if (newEvents.length > 0) {
    const lastEventId = Math.max(...newEvents.map(event => Number(event.id)));

    const { error } = await supabase
        .from("bot_state")
        .update({
            value: String(lastEventId),
            updated_at: new Date().toISOString()
        })
        .eq("key", "last_notified_event_id");

    if (error) {
        console.log("Ошибка сохранения последнего ID:", error);
    } else {
        console.log("Последний ID сохранён:", lastEventId);
        }
    }


    scheduleRunning = false;
}
// Запускаем проверку сразу при старте бота
void schedule_admin_events();

// Затем проверяем новые мероприятия каждые 2 минут
setInterval(() => {
    void schedule_admin_events();
}, 60 * 60 * 1000);   //1 * 60 * 1000); это минута








/*======================================================================
                                ФУНКЦИИ  
======================================================================*/


async function editMessage(ctx, message) {
    try {
        const result = await ctx.api.editMessage(ctx.message.body.mid, message);



        if (!result.success) {
            console.log("ОШИБКА ИЗМЕНЕНИЯ:", result.message);
            return await ctx.reply('1Ошибка изменения сообщения :(');
        }

        return result;
    } catch (error) {
        console.error('Ошибка изменения сообщения:', error);
        return await ctx.reply('2Ошибка изменения сообщения :(');
    }
}




async function checkUser(userId: number) { // проверяет, есть ли юзер в базе данных = нажал ли он кнопку о подтверждении польз. соглашения
    //  await checkUser(ctx.user.user_id);
    const { data } = await supabase
        .from("bot_users")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();

    return data ? 1 : 0;

}




async function showStartMenu(ctx) {
    return ctx.reply(
        'текс текс текст\n' +
        "" +
        "" +
        "",
        {
            format: 'markdown', attachments: [
                Keyboard.inlineKeyboard([[Keyboard.button.callback('Круто, давай дальше!', 'back_to_menu')]])
            ]
        }
    );
}

async function main_menu(ctx) {
    const message = {
        text: `Главное меню.\n   Выбери движуху:`,
        format: 'markdown',
        attachments: [MainKeyboard]
    }
    await editMessage(ctx, message);
}





async function deleteMessage(ctx) { //вместо удаления сообщений их нужно изменять (при обновлнеиии!)
  const result = await ctx.deleteMessage();
  if(!result.success){
      console.log("\n\n\n\n!!!!!!!!!!!!!!!!!!!ОШИБКА УДАЛЕНИЯ!!!!!!!!!!!!!!!!!!!!!!!!!!!\n\n");
      console.log(result);
      return await ctx.reply('Ошибка удаления :(');}

}



function localToUtc(date: string): string | null { // из ульяновского в uts 
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(date)) return null;

    const result = new Date(date.replace(" ", "T") + ":00+04:00");

    if (isNaN(result.getTime())) return null;

    return result.toISOString().replace("Z", "+00:00");
}


function utcToLocal(date: string): string { // из utc в ульяновское 
    return new Date(date).toLocaleString("sv-SE", {
        timeZone: "Europe/Ulyanovsk",
        hourCycle: "h23"
    }).slice(0, 16);
}

function timestampToLocal(timestamp: number): string {
    return new Date(timestamp).toLocaleString("sv-SE", {
        timeZone: "Europe/Ulyanovsk",
        hourCycle: "h23"
    }).slice(0, 16);
}




async function updateEventMessage(ctx, event, keyboard) {
    const text = formatEventMessage(event);
    let image;

    if (event.image_url) {
        try {
            image = await bot.api.uploadImage({ url: event.image_url });
        } catch (error) {
            console.error(`2-Не удалось загрузить изображение мероприятия ${event.id}:`, error);
        }
    }

    const date = timestampToLocal(ctx.callback.timestamp);

    const message = {
        text: `${text}\n\nИзменено/Обновлено: ${date}`,
        format: 'markdown',
        attachments: [
            ...(image ? [image.toJson()] : []),
            keyboard
        ]
    };

    await editMessage(ctx, message);
}







// получает обновлённый event
async function getEvent(eventId,ctx) {
    const { data: event, error } = await supabase
        .from('events')
        .select('*')
        .eq('id', eventId)
        .single();

    if (error || !event) {
        console.error('1-Ошибка получения мероприятия:', error.details);

        
        const message = {
            text: `Ошибка! \n # ${error.details == 'The result contains 0 rows' ? 'Мероприятие с этим id удалено из базы данных' : error.details} \n (id = ${eventId}) `,
            format: 'markdown',
            attachments: [hideKeyboard]
        }

        await editMessage(ctx, message);

        return;
    }

    return event;
}






/*======================================================================
        БОТА ОТКРЫЛИ В ПЕРВЫЙ РАЗ (ну или после удаления чата ну или диплинк открыли)
======================================================================*/

bot.on('bot_started', async  (ctx) => {

    const payload = (ctx.update as { payload?: string | null }).payload;

    console.log('___________________Payload =', payload);


    //https://share.google/aimode/BNQwMkXeuzkWRgI9t
    /*
    if (payload === 'about_us') { // это проверка диплинка

        return ctx.reply(
            'ЗДЕСЬ БУДЕТ ОПИСАНИЕ ПРОЕКТА И ТД',
            { attachments: [about_usKeyboard] }
        );
    } */

    console.log(ctx.user.user_id);
    if (await checkUser(ctx.user.user_id) == 0) {
        return ctx.reply(
            //'Это самое первое сообщение, которое увидит юзер, когда включит бота(если он без диплинка запустил его)\nздесь надо кратко написать чем он поможет юзеру\n' +
            "«УлДвиж» - информационный бот, предназначенный для сбора и публикации сведений о мероприятиях из открытых источников.\n\n" +
            "Используя бота, вы **подтверждаете**, что **ознакомились** с [Пользовательским соглашением](https://max.ru/channel_Uldvizh/AaGTJSY2I5I) и **принимаете его условия**." +
            "",
            { format: 'markdown', attachments: [Keyboard.inlineKeyboard([[Keyboard.button.callback('Принять и продолжить', 'yesagreement')]])] }
        );
    }
    else {
        ctx.reply("приветик ты уже записан в базе дынных");
        return showStartMenu(ctx);
    }
});






/*======================================================================
актионы ACTIONs
======================================================================*/


bot.action('remove_message', async (ctx) => { 
  deleteMessage(ctx);
});



//актион изменяет любое сообщение до main
bot.action('back_to_menu', async (ctx) => {

    main_menu(ctx);

});




bot.action('about_us', async (ctx) => {

    const message = {
        text: `# **ЗДЕСЬ БУДЕТ ОПИСАНИЕ ПРОЕКТА И ТД**`,
        format: 'markdown',
        attachments: [about_usKeyboard]
    }
    await editMessage(ctx, message);

});






bot.action('yesagreement', async (ctx) => {
    console.log(ctx.user);


    
    const { data, error } = await supabase
        .from("bot_users")
        .upsert({
            user_id: ctx.user.user_id,
            first_name: ctx.user.first_name,
            last_name: ctx.user.last_name,
            last_seen_at: new Date(ctx.user.last_activity_time).toISOString(),
        }, {
            onConflict: "user_id"
        })
        .select()
        .single();

    if (error) {
        console.error("Ошибка сохранения пользователя:", error);
        ctx.replay("что-то пошло не так, попробуйте позже");
        return;
    }


    //deleteMessage(ctx);

    main_menu(ctx);




});










/*======================================================================
КОМАНДЫ
======================================================================*/


bot.command('start', async (ctx) => {

    if (ctx.isAdmin) {
        //console.log(ctx.update.message.sender); //данные об отправителе
        await ctx.reply(`Привет, админ ${ctx.update.message.sender.name}! Ты подписал себе смертный приговор`);
    }
    
    else {
        await ctx.reply('Привет, пользователь!');
    }

    await ctx.reply('окей, ты ввёл команду start, зачем йоу?');


    return showStartMenu(ctx);

 
});






/*======================================================================
КЛАВИАТУРКИ
======================================================================*/



const MainKeyboard = Keyboard.inlineKeyboard([
    [
        Keyboard.button.callback('testik edit', 'testik'),
        Keyboard.button.callback('Информация', 'about_us'),

    ],

]);




const hideKeyboard = Keyboard.inlineKeyboard([
    [
        Keyboard.button.callback('Скрыть', 'remove_message'),
    ],
])



const about_usKeyboard = Keyboard.inlineKeyboard([
    [
      Keyboard.button.link('🍕сайт🍕', 'https://dopizza.github.io/TEST-VAIBCODE/'),
      Keyboard.button.link('гитхаб', 'https://github.com/Uldvizh'),
      
    ],

    [
        Keyboard.button.link('Пользовательское соглашение', 'https://max.ru/channel_Uldvizh/AaGTJSY2I5I'),

    ],

    [
      Keyboard.button.callback('Вернуться', 'back_to_menu'),
    ],


]);








/*======================================================================
ВСЁ ДЛЯ АДМИНОВ      #mad 
======================================================================*/





/*======================================================================
                           КЛАВИАТУРЫ      #mad 
======================================================================*/

const event_schedule_Keyboard = (event: Event) => Keyboard.inlineKeyboard([
    //const event_schedule_Keyboard = Keyboard.inlineKeyboard([

    [
        Keyboard.button.callback('Обновить', `update_event:${event.id}`), // готовая
    ],


    [
        Keyboard.button.callback('Изменить...', `edit_event:${event.id}`),
    ],


    [
        Keyboard.button.callback('Скрыть', 'remove_message'), //готовая
    ],


]);


const event_edit_Keyboard = (event: Event) => Keyboard.inlineKeyboard([

    [
        Keyboard.button.callback('Статус', `edit_status:${event.id}`),
    ],

    [
        Keyboard.button.callback('Название', `edit_field:${event.id}:title`),
        Keyboard.button.callback('Описание', `edit_field:${event.id}:description`),
    ],

    [
        Keyboard.button.callback('🕒Начало', `edit_field:${event.id}:start_date`),
        Keyboard.button.callback('🕞Конец', `edit_field:${event.id}:end_date`),
    ],

    [
        Keyboard.button.callback('💵 Цена', `edit_field:${event.id}:price`),
        Keyboard.button.callback('🔞 Возраст', `edit_age:${event.id}`),
        Keyboard.button.callback('Категория', `edit_field:${event.id}:type`),
    ],

    [
        Keyboard.button.callback('Ист', `edit_field:${event.id}:source_url`),
        Keyboard.button.callback('⚠️', `edit_field:${event.id}:warning`),
        Keyboard.button.callback('📍', `edit_field:${event.id}:address`),
        Keyboard.button.callback('Ист2', `edit_field:${event.id}:source2_url`),
        Keyboard.button.callback('📡', `edit_field:${event.id}:broadcaster_url`),
    ],

    [
        Keyboard.button.callback('Вернуться', `update_event:${event.id}`),
    ],

    [
        Keyboard.button.callback('Скрыть', 'remove_message'),
    ],

]);


const edit_status_Keyboard = (event: Event) =>
    Keyboard.inlineKeyboard([
        [
            Keyboard.button.callback('❌rejected', `edit_status:${event.id}:rejected`),
            Keyboard.button.callback('🏁end', `edit_status:${event.id}:end`),
        ],
        [
            Keyboard.button.callback('⌛️pending', `edit_status:${event.id}:pending`),
            Keyboard.button.callback('✅approved', `edit_status:${event.id}:approved`),
        ],
        [
            Keyboard.button.callback('Вернуться', `edit_event:${event.id}`),
        ],
        [
            Keyboard.button.callback('Скрыть', 'remove_message'),
        ],
    ]);


const edit_age_Keyboard = (event: Event) =>
    Keyboard.inlineKeyboard([
        [
            Keyboard.button.callback('0+', `edit_age:${event.id}:0`),
            Keyboard.button.callback('3+', `edit_age:${event.id}:3`),
            Keyboard.button.callback('6+', `edit_age:${event.id}:6`),
        ],

        [
            Keyboard.button.callback('12+', `edit_age:${event.id}:12`),
            Keyboard.button.callback('16+', `edit_age:${event.id}:16`),
        ],

        [
            Keyboard.button.callback('18+', `edit_age:${event.id}:18`),
            Keyboard.button.callback('21+', `edit_age:${event.id}:21`),
        ],

        [
            Keyboard.button.callback('Вернуться', `edit_event:${event.id}`),
        ],
        [
            Keyboard.button.callback('Скрыть', 'remove_message'),
        ],
    ]);



/*======================================================================
                           ФУНКЦИИ      #mad 
======================================================================*/



function formatEventMessage(event: Event): string {
    return [
        `#    _{ID: ${event.id}}` + ` ${event.status || "^^нету^^"}` + "_",

        `**Название:** ${event.title || "^^нету^^"}`,



        `**Описание:** ${event.description || "^^**++нету++**^^"}`,

        `**🕒 Начало:** ${event.start_date ? utcToLocal(event.start_date) : "^^**++нету++**^^"}`,

        `**🕞 Конец:** ${event.end_date ? utcToLocal(event.end_date) : "^^**++нету++**^^"}`,


        `**💵 Цена:** ${event.price ?? "^^**++нету++**^^"}`,

        `**🔞 Возраст:** ${event.age != null ? `${event.age}+` : "^^**++нету++**^^"}`,

        `**Категория:** ${event.type || "^^**++нету++**^^"}`,


        `**Источник:** ${event.source
            ? event.source_url
                ? `[${event.source}](${event.source_url})`
                : `**${event.source}** ^^**++нету ссылки++**^^`
            : event.source_url
                ? `[**название отсутствует**](${event.source_url})`
                : "^^**++нету++**^^"}`,





        `\n**⚠️ Предупреждение:** ${event.warning || "нету"}`,

        `_📍 Адрес:_ ${event.address || "_нету_"}`,

        `_Источник2:_ ${event.source2
            ? event.source2_url
                ? `[${event.source2}](${event.source2_url})`
                : `**${event.source2}** ^^**++нету ссылки++**^^`
            : event.source2_url
                ? `[**название отсутствует**](${event.source2_url})`
                : "_нету_"}`,


        `_📡Вещатель:_ ${event.broadcaster
            ? event.broadcaster_url
                ? `[${event.broadcaster}](${event.broadcaster_url})` // работает
                : `**${event.broadcaster}** ^^**++нету ссылки++**^^` // работает
            : event.broadcaster_url
                ? `[**название отсутствует**](${event.broadcaster_url})`
                : "_нету_"}`, // работает


        `_Доп:_ _\`${event.external_id || "нету"}\`_`,

        `**🕒 Начало старое:** ${event.start_date || "^^**++нету++**^^"}`,

        `**🕞 Конец старое:** ${event.end_date || "^^**++нету++**^^"}`,

    ].filter(Boolean).join("\n");
}



/*======================================================================
                           АКТИОН actions      #mad 
======================================================================*/




bot.action(/^update_event:(\d+)$/, async (ctx) => { // после рекурсии в ctx.match лежит 'update_event:342' и '342'
    const eventId = Number(ctx.match[1]);
    //console.log("номер :", eventId); //console.log(eventId, ctx);



    /*

 /  /  - задаём регулярку
^ начало строки будет ...
(и) — группа 
\d+ число
 $ ожидаем конеч строки */





    const event = await getEvent(eventId, ctx);


    if (!event) return;

    console.log(event.title, event.id);
    //мы получили обновлённое мероприятие, теперь его нужно просто обновить в максе (изменить старое)


    await updateEventMessage(
        ctx,
        event,
        event_schedule_Keyboard(event)
    );



});




bot.action('cancel_edit', async (ctx) => {
    const userId = ctx.user?.user_id;

    if (!userId) return;

    const state = editingEvent.get(userId);

    if (!state) return;

    await ctx.api.deleteMessage(state.messageId);

    editingEvent.delete(userId);
});




bot.action(/^edit_age:(\d+)$/, async (ctx) => { // после рекурсии в ctx.match лежит 'update_event:342' и '342'
    const eventId = Number(ctx.match[1]);
    //console.log("номер :", eventId); //console.log(eventId, ctx);



    const event = await getEvent(eventId, ctx);


    if (!event) return;

    console.log(event.title, event.id);
    //мы получили обновлённое мероприятие, теперь его нужно просто обновить в максе (изменить старое)


    await updateEventMessage(
        ctx,
        event,
        edit_age_Keyboard(event)
    );



});


bot.action(/^edit_age:(\d+):(\d+)$/, async (ctx) => {
    const eventId = Number(ctx.match[1]);
    const age = ctx.match[2];

    const { error } = await supabase
        .from('events')
        .update({ age })
        .eq('id', eventId);

    if (error) {
        console.error('Ошибка изменения возраста:', error);
        return;
    }

    const event = await getEvent(eventId, ctx);
    if (!event) return;

    await updateEventMessage(
        ctx,
        event,
        event_edit_Keyboard(event)
    );
});





bot.action(/^edit_status:(\d+)$/, async (ctx) => { // после рекурсии в ctx.match лежит 'update_event:342' и '342'
    const eventId = Number(ctx.match[1]);
    //console.log("номер :", eventId); //console.log(eventId, ctx);



    const event = await getEvent(eventId, ctx);


    if (!event) return;

    console.log(event.title, event.id);
    //мы получили обновлённое мероприятие, теперь его нужно просто обновить в максе (изменить старое)


    await updateEventMessage(
        ctx,
        event,
        edit_status_Keyboard(event)
    );



});





bot.action(/^edit_status:(\d+):(pending|approved|rejected|end)$/, async (ctx) => {
    const eventId = Number(ctx.match[1]);
    const status = ctx.match[2];

    const { error } = await supabase
        .from('events')
        .update({ status })
        .eq('id', eventId);

    if (error) {
        console.error('Ошибка изменения статуса:', error);
        return;
    }

    const event = await getEvent(eventId, ctx);
    if (!event) return;

    await updateEventMessage(
        ctx,
        event,
        event_edit_Keyboard(event)
    );
});







bot.action(/^edit_event:(\d+)$/, async (ctx) => { // после рекурсии в ctx.match лежит 'edit_event:342' и '342'
    const eventId = Number(ctx.match[1]);
    //console.log("номер :", eventId); //console.log(eventId, ctx);



    const event = await getEvent(eventId, ctx);


    if (!event) return;

    console.log(event.title, event.id);
    //мы получили обновлённое мероприятие, теперь его нужно просто обновить в максе (изменить старое)


    await updateEventMessage(
        ctx,
        event,
        event_edit_Keyboard(event)
    );

    // если всё хорошо, то сейчас мы должны дать возможность изменить сообщение, но это потом реализую

});





bot.action(
    /^edit_field:(\d+):(title|description|start_date|end_date|price|type|source|source_url|warning|address|source2|source2_url|broadcaster_url)$/,
    async (ctx) => {
        const eventId = Number(ctx.match[1]);
        const field = ctx.match[2];
        const userId = ctx.user?.user_id;

        if (!userId || !ADMIN_IDS.includes(userId)) return;



        const cancel = Keyboard.inlineKeyboard([
            [
                //Keyboard.button.callback('Скрыть (убрать потом т.к надо писать /cancel)', 'remove_message'),
                //Keyboard.button.clipboard('Скоп./cancel', '123'),
                Keyboard.button.callback('Отменить', 'cancel_edit'),

                ...field === "start_date" || field === "end_date" ? [Keyboard.button.clipboard('📋время сейчас', `${timestampToLocal(ctx.update.timestamp)}`),] : [],
            ],
        ]);




        const message = await ctx.reply(
            `Введи новое значение для поля **${fieldNames[field]}**.\n` +
            `${field === 'price' ? '^^ВВЕДИ ТОЛЬКО ЧИСЛО^^\n **-1 = всвободный взнос**\n' : ""}` +
            `${field === "start_date" || field === "end_date" ? 'Пример: 2026-12-31 03:33\n _2026 год 12 месяц 31 число 3 ночи 33 минуты_\n\n' : ""}` +
            'Или нажми отменить',
            {
                format: 'markdown', // [Keyboard.button.callback('Скрыть', 'remove_message'),],])]
                attachments: [cancel] // добавить возмонжное кирование даты,?
            }
        );

        editingEvent.set(userId, {
            eventId,
            field,
            messageId: message.body.mid,       // сообщение с сфтсуд
            eventMessageId: ctx.message.body.mid //карточка
        });
    }
);












// ОТПРАВКА СООБЩЕНИЯ С КАКИМТО ИЗМЕНЕНИЕМ МЕРО


bot.on('message_created', async (ctx) => {
    console.log(ctx.update.message);

    const userId = ctx.user.user_id;

    if (!userId || !ADMIN_IDS.includes(userId)) {
        if (ctx.message.body.text !== '') return ctx.reply(ctx.message.body.text);
    }

    const state = editingEvent.get(userId);
    if (!state) {
        if (ctx.message.body.text !== '') return ctx.reply(ctx.message.body.text);
        else deleteMessage(ctx); 
    }

    /*

    // Обработчик для всех остальных входящих сообщений 
    bot.on('message_created', (ctx) => ctx.reply(ctx.message.body.text));
    */



    const text = ctx.message.body.text?.trim();
    const userMessageId = ctx.message.body.mid;


    deleteMessage(ctx);  // удаляем написанное сообщение

   // console.log(ctx);
   


    let value: string | number = text;

    if (state.field === 'price') {
        const number = Number(text);

        if (!Number.isInteger(number)) {


            return ctx.reply(
                //'Это самое первое сообщение, которое увидит юзер, когда включит бота(если он без диплинка запустил его)\nздесь надо кратко написать чем он поможет юзеру\n' +
                "дурак, ЧИСЛО вводи ты же ставишь ЦЕНУ",
                { format: 'markdown', attachments: [hideKeyboard] }
            );

        }

        value = number;
    }

    if (state.field === 'start_date' || state.field === 'end_date') {
        const result = localToUtc(text);

        if (!result) {
            return ctx.reply(
                "ну ты и дурак семпай\nПример: `2026-11-28 14:10`",
                { format: 'markdown', attachments: [hideKeyboard] }
            );
        }

        value = result;
    }






    const { error } = await supabase
        .from('events')
        .update({ [state.field]: value })
        .eq('id', state.eventId);

    if (error) {
        console.error(error);
        return;
    }





    const event = await getEvent(state.eventId, ctx);

    const text2 = await formatEventMessage(event);
    await ctx.api.deleteMessage(state.messageId); // удаляем сообщение-помогатор

    console.log("тектс который изменился ",text);
    let image;

    if (event.image_url) {
        try {
            image = await bot.api.uploadImage({ url: event.image_url });
        } catch (error) {
            console.error(`2-Не удалось загрузить изображение мероприятия ${event.id}:`, error);
        }
    }
    
    const date = timestampToLocal(ctx.update.timestamp);
    console.log("время=", date);




    await ctx.api.editMessage(state.eventMessageId, {
        text: `${text2}\n\n поле **${fieldNames[state.field]}** изменено: ${date}`,
        format: 'markdown',
        attachments: [
            ...(image ? [image.toJson()] : []),
            event_edit_Keyboard(event)
       
        ]



        
    });




    editingEvent.delete(userId);

});




















































/*======================================================================
                        ВЕБХУКИ
                        https://github.com/max-messenger/max-bot-api-client-ts/blob/main/examples/webhook-custom-server-bot.ts
                        https://github.com/max-messenger/max-bot-api-client-ts/blob/main/examples/webhook-bot.ts

======================================================================*/


/*
const BACKEND_URL = process.env.BACKEND_URL; // ссылка на бекенд вебхук
const secret = process.env.WEBHOOK_SECRET;
const path = "/webhook";


const handleUpdate = bot.webhookCallback({
    domain: BACKEND_URL,
    path,
    secret
});

createServer(handleUpdate).listen(7126, async () => {
    const webhookUrl = `${BACKEND_URL}/api/webhook`;

    await bot.api.subscribe(
        webhookUrl,
        secret,
        [
            "message_created",
            "bot_started",
            "message_callback"
        ]
    );

    console.log("Webhook запущен:", webhookUrl);
});



*/

bot.start();