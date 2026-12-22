



# 修改记录

| 版本  | 描述                                                         | 时间       | 修改人        |
| ----- | ------------------------------------------------------------ | ---------- | ------------- |
| 0.1   | 初版协议                                                     | 2024/8/12  | 黄高波/林茂钦 |
| 0.2   | 1、修改协议的size为只包含data2、添加 2.4.8 上报指法协议3、添加MCU ID和错误码定义项 | 2024/8/12  | 黄高波        |
| 0.3   | 1、将采集开始和采集结束合并为一条指令2、将开始自动演奏和结束自动演奏合并为同一条指令3、静音模式增加打开静音和关闭静音 | 2024/8/13  | 林茂钦        |
| 0.4   | 添加附录4，其它补充描述添加off无变化键的上报描述             | 2024/8/14  | 黄高波        |
| 0.5   | 1、修改上报下发协议字段，增加时间戳信息。2、2.1.3增加关键名词释义。3、去掉2.4.8重复动捕信息。 | 2024/8/14  | 林茂钦        |
| 0.6   | 1、修改高频数据上报方式为组包发送。2、将榔锤列位单独的cmd。  | 2024/8/16  | 林茂钦        |
| 0.7   | 1、2.2.4 预设数据演奏中，添加一个参数项play_speed            | 2024/8/26  | 黄高波        |
| 0.8   | 添加琴狗联动、双键联动、3D琴键设置                           | 2024/9/18  | 黄高波        |
| 0.9   | 添加midi播放                                                 | 2024/10/08 | 黄高波        |
| 0.11  | 添加传递wifi名称和密码                                       | 2024/10/09 | 黄高波        |
| 0.12  | 添加钢琴校正指令、添加下位机调试指令                         | 2024/12/19 | 林茂钦        |
| 0.13  | 添加MCU升级协议                                              | 2025/02/24 | 黄高波        |
| 0.14  | 添加心跳包协议                                               | 2025/03/05 | 熊成龙        |
| 0.15  | 添加如下几项：2.4.10 RK下发touch过程中的位置信息2.4.11 RK下发touch过程中的速度信息2.4.12 RK下发touch过程中的位置、速度信息 | 2025/04/10 | 黄高波        |
| 0.16  | 添加PID参数设置接口                                          | 2025/04/25 | 林茂钦        |
| 0.17  | 添加PID参数获取接口                                          | 2025/04/29 | 林茂钦        |
| 0.18  | 添加锤数据透传接口                                           | 2025/06/06 | 林茂钦        |
| 1.01  | 删除部分部分不用的协议；重新归类部分协议；新增1条协议。详情见文档<<协议变更-2025-0702>> | 2025/07/02 | 黄高波        |
| 1.02  | 新添加命令0x0a, 用于向MCU同步归一化数据                      | 2025/07/14 | 黄高波        |
| 1.03  | 根据软件先转，把与MCU通讯的数据协议的头修改为0x5AA5          | 2025/07/30 | 黄高波        |
| 1.0.4 | 修改异常上报详细内容，增加错误码定义                         | 2025/08/22 | 林茂钦        |
| 1.0.5 | 增加on新指令，控制范围增加到0~8195                           | 2025/8/29  | 林茂钦        |
| 2.0.1 | 统一帧格式为HEAD+CMD+SEQ+SIZE+DATA+CRC                       | 2025/10/28 | 林茂钦        |
| 2.0.2 | 添加新的命令0x25, 用于linux下发打包的控制数据                | 2025/11/21 | 黄高波        |
| 2.0.3 | 开关状态增加闭环数据上报开关。添加命令0xC6用于上报闭环控制数据。PID参数设置增加pd滤波pd_filter_alph， | 2025/12/18 | 林茂钦        |

# 1、协议格式

## 1.1 常规控制与回复

| HEAD | CMD  | SEQ  | SIZE | DATA[] | CRC  |
| ---- | ---- | ---- | ---- | ------ | ---- |
| 2B   | 1B   | 1B   | 1B   | nB     | 1B   |

| 字段   | 含义                                                         |
| ------ | ------------------------------------------------------------ |
| HEAD   | 帧头，固定为 0x5AA5                                          |
| CMD    | 应用功能码                                                   |
| SEQ    | 帧标识（区分高频率相同命令），远端下发0x01-0x7F，本地返回 SEQ\|0x80 |
| SIZE   | DATA的长度，最长102Bytes                                     |
| DATA[] | 数据                                                         |
| CRC    | 8位CRC，从HEAD计算到DATA结束                                 |

注：字节排列采用**小端**格式。

- SEQ说明

| SEQ        |                                                              |
| ---------- | ------------------------------------------------------------ |
| Linux 发送 | 0x01-0x7F                                                    |
| MCU响应    | 回复的CMD是在接收的CMD值\|0x80， 回复的SEQ是在接收的SEQ\|0x80,(0x81-0xFF) |

# 2、协议内容

## 2.1 命令汇总

### 2.1.1 控制CMD

| 类型       | CMD                     | DESCRIPTION     | DATA |
| ---------- | ----------------------- | --------------- | ---- |
| 命令       | 0x01                    | 系统复位        |      |
| 0x02       | 获取版本号与编译时间    |                 |      |
| 0x03       | 静音                    |                 |      |
| 0x04       | 控制TRM位置数据上报     |                 |      |
| 0x05       | 采集状态同步            |                 |      |
| 0x06       | 钢琴位置校准            |                 |      |
| 0x07       | 设置PID参数             |                 |      |
| 0x08       | 获取PID参数             |                 |      |
| 0x09       | 心跳包                  |                 |      |
| 0x0a       | 同步归一化数据          |                 |      |
| 0x0b       | 设置开关状态            |                 |      |
| 0x0c       | 播放控制                |                 |      |
| 播放       | 0x21                    | Linux下发琴键on |      |
| 0x22       | Linux下发琴键off        |                 |      |
| 0x23       | Linux下发touch位置信息  |                 |      |
| 0x24       | Linux下发琴键on（8192） |                 |      |
| 0x25       | Linux下发打包的控制数据 |                 |      |
| 采集       | 0xC1                    | 采集上报琴键on  |      |
| 0xC2       | 采集上报琴键aftertouch  |                 |      |
| 0xC3       | 采集上报琴键off         |                 |      |
| 0xC4       | 采集上报榔锤            |                 |      |
| 0xC5       | MCU上报CPLD锤速原始数据 |                 |      |
| 固件升级   | 0x31                    | 启动升级        |      |
| 0x32       | 传送数据包              |                 |      |
| 0x33       | 传送完成                |                 |      |
| 0x34       | 升级停止                |                 |      |
| 0x35       | 查询升级状态            |                 |      |
| 下位机调试 | 0x7F                    | 下位机调试指令  |      |

## 2.2 Linux主动向MCU下发指令【0x01~0x2f】

### 2.2.1 系统复位

- Linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x01 | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```C
typedef struct
{
    uint8_t mcu_id;        //0xff:所有的MCU都复位， 其它为指定id的mcu
}cmd_reset;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x81 | SEQ\|0x80 | 2    |         |      |

DATA[] 结构体：

```Plain
typedef struct
{
    uint8_t mcu_id;        //MCU对应定义的ID
    uint8_t ack;        //收到命令后，能做复位就回复0，否则就回复1
}    cmd_reset_ack;
```

- 注：ack应答立即返回

### 2.2.2 获取版本号与编译时间

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x02 | 0x01-0x7F | 1    |         |      |

 DATA[] 结构体：

```C
typedef struct
 {
     uint8_t board_id;  // 见附录2
 } check_version;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[9] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x82 | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```C
typedef struct 
{
    uint8_t board_id;
    uint8_t total_ids;
    uint8_t major_version;
    uint8_t minor_version;
    uint8_t patch_version;
    uint32_t unixtimestamp;
} check_version_ack;
```

说明：

 \1. MCU 板卡ID 见附录2。

 2.total_ids，表示总共有多少个MCU

 2.UNIXTIMESTAMP为格林威治时间1970年01月01日00时00分00秒（北京时间1970年01月01日08时00分00秒）起至现在的总秒数

 3.每条回复只上报一个板子的版本号和时间信息

### 2.2.3 静音

- Linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x03 | 0x01-0x7F | 1    |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t action;         //0停止mute， 1开始mute,声音输出到音响， 2开始mute,声音输出到耳机
}cmd_mute;
```

- MCU回复。MCU设置完成后再向上回复结果

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x83 | SEQ\|0x80 | 1    |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t ack;        //收到命令后，MCU设置完成后再向上回复结果
}cmd_mute_ack;
```

### 2.2.4 Linux控制key-pos位置数据上报

- Linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x04 | 0x01-0x7F | 2    |         |      |

  DATA[] 结构体：

```C
typedef struct
{
    uint8_t key_id;        //按键id,如果值为0xFF,则MCU以100K频率上报所有键数据
    uint8_t send_flag;        //0--停止发送指定按键的key_pos, 1--开始发送指定按键的key_pos
}cmd_key_pos;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x84 | SEQ\|0x80 | 1    |         |      |

DATA[] 结构体：

```Plain
typedef struct
{
    uint8_t ack;        //收到命令后，key_pos有数据就回复0，否则就回复1
}    cmd_key_pos_ack;
```

- 注：ack应答立即返回

### 2.2.5 采集状态同步

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[5] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x05 | 0x01-0x7F | 5    |         |      |

 DATA[] 结构体：

```C
typedef struct
{
    uint8_t action;        //0：停止采集 1：开始采集  2暂停采集  3恢复采集
    uint32_t timestamp;    //恢复采集时，从哪个时间开始，单位100us
}cmd_collect;
```

说明：

​      1、收到开始采集指令，同步时间。

2、暂停采集时，MCU记录下timestamp时间，时间停止向前走。

3、恢复采集时，如果timestamp为0,就接着上次的采集继续进行采集；如果timestamp不为了，就以传过来的时间为准开始计时。

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x85 | SEQ\|0x80 | 1    |         |      |

  DATA[] 结构体：

```C
typedef struct
{
    uint8_t ack;           //收到命令后，统一回复0
}cmd_collect_ack;
```

### 2.2.6 钢琴位置校准

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x06 | 0x01-0x7F | 1    |         |      |

 DATA[] 结构体：

```C
typedef struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint8_t action;    // 行为，0：关闭 1：打开 2: 位置校准完成
} self_calib;
```

说明：

​      1、收到指令后，按键板会先采集按键松开时的位置，耗时约1秒。

2、一秒后，开始采集按键按下的最低的，记录最低点电压。此时应该要按下所有按键。

3、最低点记录完成后，发送action=2，完成校准，下位机将数据保存。

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x86 | SEQ\|0x80 | 2    |         |      |

  DATA[] 结构体：

```C
typedef struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint8_t ack;    // 收到命令后，统一回复0
} self_calib_ack;
```

### 2.2.7 设置PID参数

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x07 | 0x01-0x7F | 41   |         |      |

 DATA[] 结构体：

```C
typedef struct {
    uint8_t key_id;    // 按键：1~88, 89：延音踏板 90：消音 91：柔音踏板 0xFF为所有按键
    double kp;    // PID Kp
    double ki;    // PID Ki
    double kd;    // PID Kd
    double integral_max;    // 积分项上限
    double integral_min;    // 积分项下限
    double pd_filter_alpha; // 积分滤波参数
} set_pid;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x87 | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```Plain
struct {
    uint8_t ack;    // 收到命令后，统一回复0, 这条是高频命令，暂时不回复
} set_pid_ack;
```

### 2.2.8 获取PID参数

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x08 | 0x01-0x7F | 1    |         |      |

 DATA[] 结构体：

```C
typedef struct {
    uint8_t key_id;    // 按键：1~88, 89：延音踏板 90：消音 91：柔音踏板
} set_pid;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[9] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x88 | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```Plain
typedef struct {
    uint8_t key_id;    // 按键：1~88, 89：延音踏板 90：消音 91：柔音踏板
    double kp;    // PID Kp
    double ki;    // PID Ki
    double kd;    // PID Kd
    double integral_max;    // 积分项上限
    double integral_min;    // 积分项下限
    double pd_filter_alpha; // 积分滤波参数
} get_pid_ack;
```

### 2.2.9 心跳包

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[5] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x09 | 0x01-0x7F | 5    |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t mcu_id;    //0xff:获取所有mcu， 其它为指定id的mcu
    uint32_t count;    //请求计数,达到最大值复原从1开始
}cmd_heart_beat_info;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[5] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x89 | SEQ\|0x80 | 5    |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t mcu_id;    //0xff:获取所有mcu， 其它为指定id的mcu
    uint32_t count;    //请求计数,达到最大值复原从1开始
}cmd_heart_beat_info;
```

### 2.2.10 同步归一化数据

- linux发送

| HEAD | CMD  | SEQ       | SIZE  | DATA[5] | CRC  |
| ---- | ---- | --------- | ----- | ------- | ---- |
|      | 0x0a | 0x01-0x7F | (1*5) |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t key_id;    //琴键id值，1~92，最后的92可以丢弃
    uint16_t min;    //琴键未按压时的位置采样值
    uint16_t max;    //琴键按下时的最大采样值
}cmd_position_sync;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[] | CRC  |
| ---- | ---- | --------- | ---- | ------ | ---- |
|      | 0x8a | SEQ\|0x80 | 1    |        |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t ack;    //0 -- 成功收到， 1 -- 失败
}ack_position_sync;
```

*补充说明：

如果某个键因为未安装或其他异常问题，导致校准不成功时，该键的min和max都会设置为0xffff

### 2.2.11 设置开关状态

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x0b | 0x01-0x7F | 2    |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t type;    //开关的类型
    uint8_t value;    //1--打开，0--关闭
}cmd_mcu_switch;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[] | CRC  |
| ---- | ---- | --------- | ---- | ------ | ---- |
|      | 0x8b | SEQ\|0x80 | 2    |        |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t mcu_id;    //
    uint8_t ack;    //0 -- 成功处理， 1 -- 失败
}ack_mcu_switch;
```

开关type类型描述：

 enum class McuSwitchType : uint8_t {

​     MCU_THRESHOLD_PWM = 1,  // 控制mcu触发on/off的threadhold设置，

​                                           如果参数为1，设为匹配pwm模式的值；

​                                                 如果为0，设为匹配pid模式的值; 

​                                                 如不设置，默认匹配pid模式的值；

  LED_STATE = 2, // 控制LED状态，参数为1表示闪烁，为0表示关闭。

  CLOOP_STATE_UPLOADE = 3; // 闭环状态上传

  CLOOP_STATE_KEY_CTRL_ALGORITHM = 4; // 闭环控制算法选择，0为pid，1为smc

 };

### 2.2.12 播放控制

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[5] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x0C | 0x01-0x7F | 5    |         |      |

 DATA[] 结构体：

```C
typedef struct
{
    uint8_t action;        //0：停止播放 1：开始播放
    uint32_t timestamp;    //开始播放时，从哪个时间开始，单位100us
}cmd_play_ctrl;
```

说明：

​      1、收到开始播放指令，同步设定为timestamp指定的时间戳。

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x8C | SEQ\|0x80 | 1    |         |      |

  DATA[] 结构体：

```C
typedef struct
{
    uint8_t ack;           //收到命令后，统一回复0
}cmd_play_ctrl_ack;
```

### 2.2.13 设置SMC参数

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x0D | 0x01-0x7F | 41   |         |      |

 DATA[] 结构体：

```C
typedef struct {
    uint8_t key_id;    // 按键：1~88, 89：延音踏板 90：消音 91：柔音踏板 0xFF为所有按键
    double lambda;    // 滑模面斜率 λ
    double k1;    // Super-Twisting 第一项增益
    double k2;    // Super-Twisting 积分项增益
    double alpha;    // 误差差分的低通系数
    double integral_min;    // 积分下限
    double integral_max;    // 积分上限
    double kw;    // 速度补偿系数
    double kw_power;    // 速度补偿幂数
} set_smc;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x8D | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```Plain
struct {
    uint8_t ack;    // 收到命令后，统一回复0, 这条是高频命令，暂时不回复
} set_smc_ack;
```

### 2.2.14 获取SMC参数

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x0E | 0x01-0x7F | 1    |         |      |

 DATA[] 结构体：

```C
typedef struct {
    uint8_t key_id;    // 按键：1~88, 89：延音踏板 90：消音 91：柔音踏板
} set_smc;
```

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[9] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x8E | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```Plain
typedef struct {
    uint8_t key_id;    // 按键：1~88, 89：延音踏板 90：消音 91：柔音踏板
    double lambda;    // 滑模面斜率 λ
    double k1;    // Super-Twisting 第一项增益
    double k2;    // Super-Twisting 积分项增益
    double alpha;    // 误差差分的低通系数
    double integral_min;    // 积分下限
    double integral_max;    // 积分上限
    double kw;    // 速度补偿系数
    double kw_power;    // 速度补偿幂数
} get_smc_ack;
```

### 2.2.33 Linux下发琴键on

开始自动演奏后，Linux解析文件，下发on到M7,M7再控制播放

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤23） | VALUEn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0x21 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

VALUEn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~1024

 消音踏板位置: 0~1024

 柔音踏板:0~1024

### 2.2.34 Linux下发琴键off

开始自动演奏后，Linux解析文件，下发off到M7,M7再控制播放

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤23） | VALUEn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0x22 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

VALUEn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~1024

 消音踏板位置: 0~1024

 柔音踏板:0~1024

### 2.2.35 Linux下发touch位置信息

播放时，touch过程中，Linux根据录制的touch位置信息,以时间（1ms）为刻度, 按时序发给MCU

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | POS1 | TYPE2 | POS1 | ...  | TYPEn（n≤23） | POSn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ---- | ----- | ---- | ---- | ------------- | ------------ | ---- |
|      | 0x23 | 0x01-0x7F |      |      |       |      |       |      |      |               |              |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

POSn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~1024

 消音踏板位置: 0~1024

 柔音踏板:0~1024

### 2.2.36 Linux下发琴键on，范围0~8191

开始自动演奏后，Linux解析文件，下发on到M7,M7再控制播放

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤23） | VALUEn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0x24 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

VALUEn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~8191

 消音踏板位置: 0~8191

 柔音踏板:0~8191

### 2.2.37 Linux下发打包的控制数据

因系统主控服务和ACE播放服务整合需要，主控服务和ACE播放服务都把要播放的数据按播放顺序打包发送给到MCU，MCU缓存50ms左右的数据，启动播放后，延时50ms开始播放。

本接口用于主控服务和ACE播放服务将打包的数据发送给到MCU。

| HEAD | CMD  | SEQ       | SIZE | BLOCK1 | BLOCK2 | ...  | BLOCKn | CRC  |
| ---- | ---- | --------- | ---- | ------ | ------ | ---- | ------ | ---- |
|      | 0x25 | 0x01-0x7F |      |        |        |      |        |      |

数据包外层结构描述：

HEAD：包头信息，0x5AA5，长度2字节

CMD：本包的命令值（0x25），长度1字节

SEQ：通信的顺序记录号（0x01~0x7f），长度1字节

SIZE: 从SIZE到最后的CRC之间的内容的字节数（不包含SIZE和CRC本身），长度1字节

BLOCK：timestamp相同的各事件的组合（包含不同键的keyon/off/touch），长度可变

CRC：本通信数据包中，CRC之前的所有的数据的CRC8的值，长度1字节

BLOCK内部的数据结构如下：

| timestamp | size | id1  | cmd1 | value1 | id2  | cmd2 | value2 | ...  | idn  | cmdn | valuen |
| --------- | ---- | ---- | ---- | ------ | ---- | ---- | ------ | ---- | ---- | ---- | ------ |
|           |      |      |      |        |      |      |        |      |      |      |        |

BLOCK内部数据结构描述：

timestamp: 本BLOCK内各事件共同的timestamp，长度4字节

size: 本BLOCK内部size之后的所有内容的字节数（不包含size本周），长度1字节

idn: 琴键或脚踏的id值（1-91），长度1字节

cmdn:   命令值（例如keyon/keyoff/touch），长度1字节

valuen: 命令所带的值 ，长度2字节

## 2.3 传感器数据主动上报

传感器数据上报采用固定长度11Bytes

榔锤的on、琴键的off、脚踏、指法要转发给app，其它的都留在rk内部存储使用

琴键+榔锤说明：

1：On（榔锤击中琴弦传递）

2：Aftertouch（用户开始松开按键的时候采集）

3：Off（按键完全松开）

视频说明

4：视频手指键位对比数

脚踏说明：

1：On（脚开始踩则发送ON）

2：Aftertouch（脚踩下去后）

3：Off（脚完全放开后，发送off）

### 2.3.1 采集上报琴键on

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤23） | VALUEn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0xC1 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

VALUEn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~1024

 消音踏板位置: 0~1024

 柔音踏板:0~1024

### 2.3.2 采集上报琴键aftertouch

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤23） | VALUEn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0xC2 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

VALUEn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~1024

 消音踏板位置: 0~1024

 柔音踏板:0~1024

### 2.3.3 采集上报琴键off

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤23） | VALUEn（n≤23） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0xC3 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组琴键信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~23，长度1个Bytes，值定义于如下

 1-88:按键

 89:延音

 90:消音

 91:柔音

VALUEn：n=1~23，长度2个Bytes，值定义于如下

 所有多出的位前补0

 按键位置: 0-1024的相对位置 静止位值为：0

 延音踏板位置: 0~1024

 消音踏板位置: 0~1024

 柔音踏板:0~1024

### 2.3.4 采集上报榔锤

| HEAD | CMD  | SEQ       | SIZE | TIME | TYPE1 | VALUE1 | TYPE2 | VALUE2 | ...  | TYPEn（n≤20） | VALUEn（n≤20） | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ------ | ----- | ------ | ---- | ------------- | -------------- | ---- |
|      | 0xC4 | 0x01-0x7F |      |      |       |        |       |        |      |               |                |      |

SIZE：数据长度，值为3n+4，其中n代表有多少组榔锤信息。

TIME：相对于0的时间，长度4个Bytes，单位为100us

TYPEn：n=1~20，长度1个Bytes，值定义于如下

 1-88:对应按键的榔锤

VALUEn：n=1~20，长度2个Bytes，值定义于如下

 所有多出的位前补0

 榔锤速度:0-1024

### 

###  2.3.5 MCU上报CPLD锤速原始数据

| HEAD | CMD  | SEQ       | SIZE | TIME | VALUE | CRC  |
| ---- | ---- | --------- | ---- | ---- | ----- | ---- |
|      | 0xC5 | 0x01-0x7F |      |      |       |      |

 SIZE：数据长度，值为8

 TIME：相对于0的时间，长度4个Bytes，单位为100us

 VALUE：CPLD上传的原始数据，大端模式。bit[31:25]:按键编号，bit[24:0]:时间值，单位是125ns。

### 2.3.6 MCU上报按键闭环数据

| HEAD | CMD  | SEQ       | SIZE | TIME | KEY1 | CURRENT_POSITION1 | TARGET_POSiTION1 | OUTPUT1 | KEYn | CURRENT_POSITIONn | TARGET_POSiTIONn | OUTPUTn | CRC  |
| ---- | ---- | --------- | ---- | ---- | ---- | ----------------- | ---------------- | ------- | ---- | ----------------- | ---------------- | ------- | ---- |
|      | 0xC6 | 0x01-0x7F |      |      |      |                   |                  |         |      |                   |                  |         |      |

SIZE：数据长度，值为7n+4，其中n代表有多少组按键信息。

TIME：当前播放的时间，长度4个Bytes，单位为100us

KEY：按键

TARGET_POSITION：目标位置

CURRENT_POSiTION：当前位置

OUTPUT：当前输出PWM

说明：本命令需要先在2.2.11 设置开关状态中，打开闭环数据上报，才会上报数据。

DATA[] 结构体：

```C
struct {
    uint32_t timestamp;    // 当前播放的时间，单位100us
    struct 
    {
        uint8_t key_id;    // 按键ID, 1~88是88个琴键，89:延音 90:消音 91:柔音 92:选择延音
        uint16_t cur_pos;    // 当前位置
        uint16_t target_pos;    // 目标位置
        uint16_t output;    // PID输出
    } keys[35];
} close_loop_data;
```

### 2.3.15 MCU调试信息上报

| HEAD | CMD  | SEQ       | SIZE | TYPE | DATA[n] | CRC  |
| ---- | ---- | --------- | ---- | ---- | ------- | ---- |
|      | 0xCE | 0x01-0x7F | 1+n  |      |         |      |

SIZE：SIZE之后，CRC之前（包含TYPE和DATA[n]）的所有数据的长度，单位是字节数

TYPE：表示调试信息的类型。

TYPE = 1时，DATA数据：

| BOARD_ID | ON_COUNT | OFF_COUNT | TOUCH_COUNT |
| -------- | -------- | --------- | ----------- |
| 4        | 4        | 4         | 4           |

子协议结构体：

```C
typedef struct
{
    uint8_t type;        // 调试信息种类，1=mcu播放事件统计
    union {
        struct {
            uint32_t board_id;     // 板卡ID
            uint32_t on_count;     // on 次数
            uint32_t off_count;    // off 事件次数
            uint32_t touch_count;    // touch 次数
        } play_event_count;
    } detail;            // 不同种类对应不同的详细内容
} mcu_debug_info;
```

### 2.3.15 MCU异常上报

| HEAD | CMD  | SEQ       | SIZE | DATA[3] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xCF | 0x01-0x7F | 3    |         |      |

DATA[] 结构体：

```C
typedef struct
{
    uint8_t main_code;   // 异常主错误码，详见错误码定义
    uint8_t sub_code;   // 异常子错误码，详见错误码定义
    char detail[56];   // 异常详细描述信息，不超过指定个字符
} mcu_exception;
```

对于可恢复故障，传感器触发时立即上报1次，之后间隔3重传一次，故障解除后，不再上报

对于不可恢复故障，传感器触发时立即上报1次，之后间隔3重传一次

需要上报服务器，上报接口在服务器协议中定义

## 2.4 升级

​    MCU升级时序图

暂时无法在飞书文档外展示此内容

### 2.4.1 启动升级

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[12] | CRC  |
| ---- | ---- | --------- | ---- | -------- | ---- |
|      | 0x31 | 0x01-0x7F | 1    |          |      |

DATA[]结构体：

```C++
struct {
    uint32_t size;
    uint32_t total_packet_num;
    uint8_t target_major_version;
    uint8_t target_minor_version;
    uint8_t target_patch_version;
    uint8_t board_id;    // 板子ID
} upgrade_start;
```

说明：

 1、size  需要传送的数据的总的大小，单位为Byte

 2、 total_packet_num 总共需要传送多少个包

 3、 target_version 将要升级的版本信息

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xB1 | 0x01-0x7F | 1    |         |      |

DATA[] 结构体：

```C++
typedef struct
{
    uint8_t board_id;    // 板子ID，
    uint8_t ack;           //
}upgrade_generic_ack;
```

说明：

 1、ack  0表示成功， 1表示失败

### 2.4.2 传送数据包

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[64] | CRC  |
| ---- | ---- | --------- | ---- | -------- | ---- |
|      | 0x32 | 0x01-0x7F | 1    |          |      |

DATA[]结构体：

```C++
struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint16_t packet_id;
    uint8_t data[64];    // 每次传输64个字节，如果最后一包不够64字节，只传输剩余字节
} upgrade_send_packet;
```

说明：

 1、data[64] 需要传送的数据，每次传输64个字节，如果最后一包不够64字节，只传输剩余字节

 2、packet_id 数据包的id

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xB2 | 0x01-0x7F | 1    |         |      |

DATA[] 结构体：

```C++
typedef struct
{
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint8_t ack;           //收到命令后，统一回复0
}upgrade_generic_ack;
```

说明：

 1、ack  0表示成功， 1 表示接收失败且重传，2 表示接收失败且退出升级

### 2.4.3 传送完成

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x33 | 0x01-0x7F | 1    |         |      |

DATA[]结构体：

```C++
struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint16_t crc16;    // 整个固件包的crc16
} upgrade_finish;
```

说明：

 1、crc16 整个升级包的crc，大小为2个字节

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xB3 | 0x01-0x7F | 1    |         |      |

DATA[] 结构体：

```C++
typedef struct
{
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint8_t ack;           //收到命令后，统一回复0
}upgrade_generic_ack;
```

说明：

 1、ack  0表示成功， 1表示失败

### 2.4.4 升级停止

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x34 | 0x01-0x7F | 1    |         |      |

DATA[]结构体：

```C++
struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint16_t reserved;    // 备用
} upgrade_stop;
```

说明：

 1、reserved 保留字段，暂时不用

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xB4 | 0x01-0x7F | 1    |         |      |

DATA[] 结构体：

```C++
typedef struct
{
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint8_t ack;           //收到命令后，统一回复0
}upgrade_generic_ack;
```

说明：

 1、ack  0表示成功， 1表示失败

### 2.4.5 查询升级状态

- linux发送

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x35 | 0x01-0x7F | 1    |         |      |

DATA[]结构体：

```C++
struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
} upgrade_status;
```

说明：

 1、reserved 保留字段，暂时不用

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[2] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xB5 | 0x01-0x7F | 1    |         |      |

DATA[] 结构体：

```C++
struct {
    uint8_t board_id;    // 板子ID，0xFF为所有
    uint8_t state;    // 0：空闲 1：正在接收固件包 2：正在校验 3：进入升级 5：升级失败 
    uint8_t major_version;
    uint8_t minor_version;
    uint8_t patch_version;
    uint32_t unixtimestamp;    //编译时间
    uint32_t error_code;    // 错误码， 0 表示无错误
    uint8_t ack;    // 0：成功 1：失败
} upgrade_status_ack;
```

说明：

 1、state 升级状态，// 0：空闲 1：正在接收固件包 2：正在校验 3：进入升级 5：升级失败 

 2、current_version  // 当前版本

 3、uint32_t error_code;    // 错误码， 0 表示无错误

 4、ack  0表示获取状态成功， 1表示获取状态失败

## 2.5 下位机调试指令

| HEAD | CMD  | SEQ       | SIZE | DATA[n] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0x7F | 0x01-0x7F | 1    |         |      |

 DATA[] 结构体：

```C
// 0x7F 为下位机调试用接口，不对上层暴漏协议详细内容
```

说明：

- MCU回复

| HEAD | CMD  | SEQ       | SIZE | DATA[1] | CRC  |
| ---- | ---- | --------- | ---- | ------- | ---- |
|      | 0xFF | 0x01-0x7F | 1    |         |      |

  DATA[] 结构体：

```C
// 0xFF 为下位机调试用接口，不对上层暴漏协议详细内容
```

# 附录1：CRC校验程序

为了保持CRC校验的一致性，我们使用相同算法和初值的CRC算法参考如下：

C 语言实现

#include <stdio.h> unsigned char crc8(const unsigned char *data, size_t length) {    unsigned char crc = 0x00;    unsigned char polynomial = 0x07;    for (size_t i = 0; i < length; i++) {        crc ^= data[i];        for (int j = 0; j < 8; j++) {            if (crc & 0x80) {                crc = (crc << 1) ^ polynomial;            } else {                crc <<= 1;            }        }    }    return crc;} int main() {    unsigned char data[] = {0x31, 0x32, 0x33, 0x34, 0x35};  // 示例数据    unsigned char crc = crc8(data, sizeof(data));    printf("CRC-8 checksum: 0x%02X\n", crc);    return 0;}

C++ 语言实现

#include <iostream>#include <vector> unsigned char crc8(const std::vector<unsigned char>& data) {    unsigned char crc = 0x00;    unsigned char polynomial = 0x07;     for (auto byte : data) {        crc ^= byte;        for (int j = 0; j < 8; j++) {            if (crc & 0x80) {                crc = (crc << 1) ^ polynomial;            } else {                crc <<= 1;            }        }    }     return crc;} int main() {    std::vector<unsigned char> data = {0x31, 0x32, 0x33, 0x34, 0x35};  // 示例数据    unsigned char crc = crc8(data);    std::cout << "CRC-8 checksum: 0x" << std::hex << static_cast<int>(crc) << std::endl;    return 0;}

Java 语言实现

public class CRC8 {    public static byte crc8(byte[] data) {        byte crc = 0x00;        byte polynomial = 0x07;        for (byte b : data) {            crc ^= b;            for (int j = 0; j < 8; j++) {                if ((crc & 0x80) != 0) {                    crc = (byte) ((crc << 1) ^ polynomial);                } else {                    crc <<= 1;                }            }        }        return crc;    }     public static void main(String[] args) {        byte[] data = {0x31, 0x32, 0x33, 0x34, 0x35};  // 示例数据        byte crc = crc8(data);        System.out.printf("CRC-8 checksum: 0x%02X%n", crc);    }}

iOS (Objective-C) 实现

#import <Foundation/Foundation.h> unsigned char crc8(const unsigned char *data, size_t length) {    unsigned char crc = 0x00;    unsigned char polynomial = 0x07;    for (size_t i = 0; i < length; i++) {        crc ^= data[i];        for (int j = 0; j < 8; j++) {            if (crc & 0x80) {                crc = (crc << 1) ^ polynomial;            } else {                crc <<= 1;            }        }    }    return crc;} int main(int argc, const char * argv[]) {    @autoreleasepool {        unsigned char data[] = {0x31, 0x32, 0x33, 0x34, 0x35};  // 示例数据        unsigned char crc = crc8(data, sizeof(data));        NSLog(@"CRC-8 checksum: 0x%02X", crc);    }    return 0;}

# 附录2：MCU ID定义

| 板卡                 | ID号 |
| -------------------- | ---- |
| 按键采集板1（左起1） | 0x01 |
| 按键采集板2（左起2） | 0x02 |
| 按键采集板3（左起3） | 0x03 |
| 按键采集板4（左起4） | 0x04 |
| 主控MCU              | 0x05 |
| 所有板卡             | 0xFF |

# 附录3：错误码定义

| main_code | main_code 描述             | sub_code                                                     |
| --------- | -------------------------- | ------------------------------------------------------------ |
| 1         | 电流异常，不可自动恢复故障 | 1~88：1~88号按键电流异常89：柔音踏板电流异常91：弱音踏板电流异常 |
| 2         | NTC温度异常，可自动恢复    | 89：柔音踏板温度异常91：弱音踏板温度异常                     |

# 附录4：其它补充描述

1）M7上报按键事件时，只上报变化的键的状态。对于已经处于off状态的键，如果没有变化就不上报。

@林茂钦 @熊成龙 @丁海明 @张富友 