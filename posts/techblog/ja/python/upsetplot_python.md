---
uuid: 5483c0e5-9b17-43d3-aa07-dfaeae1846f8
title: Pythonでupsetplotを使う
description: 集合関係の包含関係を示すとき、ベン図より使いやすいことのあるupset plotをPythonで使用するやり方です
lang: ja
category: techblog
tags:
  - python
  - plot
created_at: "2022-05-20T18:42:50+00:00"
updated_at: "2026-12-31T00:00:00+00:00"
---

## TL;DR

集合関係の包含関係を示す際、2つや3つならベン図がわかりやすいですが、集合関係の数が増えてくるとベン図だと理解しにくくなることがあります。そこで便利なのが、Alexander Lexが2014年に提唱したUpSetPlotです。Pythonで利用する場合は以下のパッケージがあります。

::gh-card[jnothman/UpSetPlot]

ただし、最新リリースは2023年12月の0.9.0で、しばらく更新がありません（2026年12月現在）。0.9.0は、pandas 3系では描画時に`Invalid RGBA argument: nan`のエラーになります。`show_counts`を指定した場合は、NumPy 2.4以降でも`TypeError`になります。そのため、この記事ではpandas 2系とNumPy 2.3系を使います（pandas 2.3.3とNumPy 2.3.5で動作確認）。

Rでの実装例は[こちらのサイト](https://stats.biopapyrus.jp/r/graph/upset.html)を参考にしてください。

## upset plotとベン図

まず、ベン図とUpset Plotが比較されている図を見てみます。

![md={6}:upsetplot_venn](../../../public/upsetplot/upsetplot_venn.gif)
図1. venn図とupsetplot(Lex et al., 2014 Fig. 4)

3つくらいだと一長一短という感じです。集合の量的関係を見る文にはUpset Plotのほうが向いていそうです。

また、upsetplotのメリットは、拡張性が高いということです。というのは、集合関係を行で表しているため、その行に別のデータを挿入できます。例えば以下のように拡張できます。

![upsetplot_extensions](../../../public/upsetplot/upsetplot_extensions.gif)
図2. upsetplotの拡張性(Lex et al., 2014 Fig. 1)

また、集合間の量的関係を表すため、集合に属する数によってソートをかけるといったことも可能です。もちろん、拡張したデータに対してソートできます。

![md={8}:upsetplot_sort](../../../public/upsetplot/upsetplot_sort.gif)
図3. upsetplotのソート(Lex et al., 2014 Fig. 6)

## Pythonによる実装

### Install

```bash
pip install upsetplot matplotlib-venn "pandas<3" "numpy<2.4"
```

### サンプルデータの生成

upsetplotパッケージはサンプルデータを生成できるので、まずはサンプルデータで試してみます。

```python
from upsetplot import generate_counts

examples = generate_counts()
print(examples)

""" 出力
cat0   cat1   cat2
False  False  False      56
              True      283
       True   False    1279
              True     5882
True   False  False      24
              True       90
       True   False     429
              True     1957
Name: value, dtype: int64
"""
```

### 基本的なUpset PlotとVenn図の描画

#### venn図

サンプルデータを使ってベン図を作成します。ベン図の作成には、matplotlibのvenn3を使用します。

```python
import matplotlib.pyplot as plt
from matplotlib_venn import venn3

venn3(subsets=(24, 1279, 429, 283, 90, 5882, 1957), set_labels=("cat0", "cat1", "cat2"))
plt.show()
```

**出力**
![md={4}:venn](../../../public/upsetplot/venn.png)

量が歪だと少しわかりにくいです。

#### Upset Plot

サンプルデータを使って、同様にUpset Plotを作成します。

```python
import matplotlib.pyplot as plt
from upsetplot import plot

plot(examples, show_counts="%d")
plt.suptitle("A upset plot")
plt.show()
```

**出力**

![md={6}:upsetplot_basic](../../../public/upsetplot/upsetplot_basic.png)

量的関係と集合関係を分離させることで、量的関係の視覚的な理解が容易くなっています。逆に集合関係は少し理解が難しくなります。

向きを変えたり、ソートしたりも簡単にできます。

```python
plot(examples, orientation="vertical", show_counts="%d")
plot(examples, sort_by="cardinality", show_counts="%d")
plt.show()
```

![md={6}:upsetplot_basic_orientation](../../../public/upsetplot/upsetplot_basic_orientation.png)

![md={6}:upsetplot_basic_sort](../../../public/upsetplot/upsetplot_basic_sort.png)

### Upset Plotの拡張

scikit-learnに登録されている糖尿病データ（`load_diabetes`）を使ってupsetplotの拡張を試してみましょう。目的変数は、1年後の病気の進行度です。

scikit-learnがない場合はインストールします。`add_catplot`は内部でseabornを使うので、seabornもインストールします。

```bash
pip install scikit-learn seaborn "pandas<3" "numpy<2.4"
```

拡張には`UpSet`クラスを作成し、`add_catplot`メソッドを使用します。

```python
import pandas as pd
from sklearn.datasets import load_diabetes
import matplotlib.pyplot as plt
from upsetplot import UpSet

# scaled=Falseで元の単位のまま読み込む
diabetes = load_diabetes(as_frame=True, scaled=False)
diabetes_df = diabetes.data

# speamanの相関係数が高いものを上から5つとってくる
correls = diabetes_df.corrwith(diabetes.target, method="spearman").sort_values()
top_features = correls.index[-5:]

# とってきた特徴量に対してmedianより高いものをTrue or Falseで取得
diabetes_above_median = diabetes_df > diabetes_df.median(axis=0)
diabetes_above_median = diabetes_above_median[top_features]
diabetes_above_median = diabetes_above_median.rename(columns=lambda x: x + ">")

# True or Falseでとってきたものをmulti indexとして設定
diabetes_df = pd.concat((diabetes_df, diabetes_above_median), axis=1)
diabetes_df = diabetes_df.set_index(list(diabetes_above_median.columns))
diabetes_df = diabetes_df.assign(progression=diabetes.target.to_numpy())

# 描画 add_catplot methodを使うことでupsetplotを拡張できる
upset = UpSet(diabetes_df, subset_size="count", intersection_plot_elements=3)
upset.add_catplot(value="progression", kind="strip", color="blue")
upset.add_catplot(value="age", kind="strip", color="black")
upset.plot()
plt.show()
```

![upsetplot_ext_python](../../../public/upsetplot/upsetplot_ext_python.png)

青が病気の進行度（`progression`）、黒が年齢（`age`）です。`bmi`や`s5`（中性脂肪の対数とされる値）などが揃って中央値を超えているグループほど、進行度が高い傾向が見えます。

### カテゴリのリストからUpset Plotを作成する

実際のデータ(RNA-seqの発現変動遺伝子etc.,)などでは、カテゴリ列から集合関係を作成する事が多いです。そのため、カテゴリが含まれる集合からUpset Plotを作成する方法につていも記載しておきます。

カテゴリの集合をそれぞれ`category_n`として、3つのカテゴリの集合についてUpset Plotを作成します。

```python
import pandas as pd
import upsetplot

# listをpandas Seriesに変換し、初期値をTrueにする
category_1_df = pd.Series(index=category_1, data=[True] * len(category_1))
category_2_df = pd.Series(index=category_2, data=[True] * len(category_2))
category_3_df = pd.Series(index=category_3, data=[True] * len(category_3))

# それぞれのpandas Seriesを結合する。その際にTrueでない部分はNaNになるので、Falseで埋めておく。
upset_data = pd.concat((category_1_df, category_2_df, category_3_df), axis=1).fillna(
    False
)

# 行名が0, 1, 2(int)になっているので、任意の名前に変更する
mapper = {0: "col_name1", 1: "col_name2", 2: "col_name3"}
upset_data = upset_data.rename(columns=mapper)

# upsetplot.plotメソッドを使うにはmulti indexがTrue or Falseで設定されている必要があるので、set_indexメソッドを使ってmulti indexを設定
upset_data = upset_data.set_index(list(upset_data.columns))
upsetplot.plot(
    upset_data, subset_size="count", show_counts="%d", sort_categories_by=None
)
```

![md={6}:upsetplot_category_examples](../../../public/upsetplot/upsetplot_category_examples.png)

慣れてしまえばデータフレーム操作は簡単ですが、最初結構戸惑ったのでメモ代わりに残しておきます。最初にTrueで初期化するのが重要です。

## Reference

- [upsetplot Documentation](https://buildmedia.readthedocs.org/media/pdf/upsetplot/latest/upsetplot.pdf)
- Alexander Lex, Nils Gehlenborg, Hendrik Strobelt, Romain Vuillemot, Hanspeter Pfister,UpSet: Visual-ization of Intersecting Sets, IEEE Transactions on Visualization and Computer Graphics (InfoVis ‘14), vol.20, no. 12, pp. 1983–1992, 2014. doi: doi.org/10.1109/TVCG.2014.2346248
